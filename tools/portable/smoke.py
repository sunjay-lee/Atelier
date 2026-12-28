"""Run the packaged launcher in two empty projects with a private cache."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--host", action="store_true",
                    help="require the current Codex host's Node instead of portable Node")
options = parser.parse_args()
windows = os.name == "nt"
shell = shutil.which("pwsh" if windows else "sh")
if not shell:
    parser.error("PowerShell 7 (pwsh) is required" if windows else "sh is required")
repo = Path(__file__).resolve().parents[2]
meta = json.loads((repo / "package.json").read_text(encoding="utf-8"))
version = meta["version"]
account_version = meta.get("atelierAccountVersion", version)
package = repo / "dist" / f"Atelier-Account-{account_version}.zip"
with zipfile.ZipFile(package) as z:
    doc = z.read("skills/atelier/SKILL.md").decode()
    assert json.loads(z.read("plugin.json"))["version"] == account_version
language = "powershell" if windows else "sh"
script = re.search(r"^```" + language + r"\n(.+?)^```", doc, re.S | re.M).group(1)
if windows and "$env:XDG_CACHE_HOME" not in script:
    parser.error("The packaged launcher does not support an isolated Windows cache")
archive = Path("releases") / f"v{version}" / f"Atelier-Runtime-{version}.tar.gz"
pin = hashlib.sha256((repo / archive).read_bytes()).hexdigest()
assert pin in script and re.search(
    r"https://raw\.githubusercontent\.com/sunjay-lee/Atelier/[a-f0-9]{40}/"
    + re.escape(archive.as_posix()), script
), "Missing pinned runtime in account launcher"
args = [shell, "-NoProfile", "-NonInteractive", "-Command", script] if windows else [shell, "-c", script]

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    cache = root / "cache"
    cache.mkdir(mode=0o700)
    env = dict(os.environ, XDG_CACHE_HOME=str(cache))
    if windows:
        # Match the launcher's local-drive guard. Its temporary fallback must
        # stay inside this test as well, even if the user already has Atelier.
        if not re.fullmatch(r"[A-Za-z]:", cache.drive):
            parser.error("Run smoke tests with TEMP on a local Windows drive")
        env.update(TEMP=str(cache), TMP=str(cache))
    if options.host:
        env.pop("ATELIER_PORTABLE_NODE", None)
    else:
        env["ATELIER_PORTABLE_NODE"] = "1"
    # Keep the runner's PATH intact. The launcher must honor the explicit switch
    # even on a machine where a supported Codex or system Node is already present.
    previous = None
    fields = ("platform", "node", "nodePath", "nodeSource", "source", "sha256")
    for i in range(2):
        project = root / ("空白 作品 " + str(i))
        project.mkdir()
        if i:
            env["ATELIER_OFFLINE"] = "1"
            env["HTTPS_PROXY"] = "http://127.0.0.1:1"
        d = json.loads(subprocess.check_output(args, cwd=project, env=env, timeout=360))
        print(json.dumps({k: d.get(k) for k in fields}), flush=True)
        assert d["version"] == version and d["ok"] and d["scopeAudit"] and d["exactStyles"], d
        assert d["source"] == ("cache" if i else "download"), d
        assert d["sha256"] == pin, d
        expected_node = "codex" if options.host else ("portable-cache" if i else "portable-download")
        assert d["nodeSource"] == expected_node, d
        tool = [d["nodePath"], d["entry"]]
        assert all(Path(p).is_absolute() and Path(p).is_file() for p in tool), d
        assert cache in Path(d["entry"]).resolve().parents, d
        assert (cache in Path(d["nodePath"]).resolve().parents) == (not options.host), d
        result = json.loads(subprocess.check_output(
            tool + ["styles", "水墨 × 木刻", "--exact"], cwd=project, env=env, timeout=60
        ))
        assert [m["id"] for m in result["matches"]] == ["ink", "ukiyo-e"]
        assert not list(project.iterdir())
        if previous is not None:
            assert previous == tool
        previous = tool
