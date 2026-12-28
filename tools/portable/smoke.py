"""CI: exercise the exact account-skill text on disposable Linux/Windows runners."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

windows = os.name == "nt"
shell = shutil.which("pwsh" if windows else "sh")
meta = json.loads(Path("package.json").read_text(encoding="utf-8"))
version = meta["version"]
account_version = meta.get("atelierAccountVersion", version)
package = Path("dist") / f"Atelier-Account-{account_version}.zip"
with zipfile.ZipFile(package) as z:
    doc = z.read("skills/atelier/SKILL.md").decode()
    assert json.loads(z.read("plugin.json"))["version"] == account_version
language = "powershell" if windows else "sh"
script = re.search(r"^```" + language + r"\n(.+?)^```", doc, re.S | re.M).group(1)
args = [shell, "-NoProfile", "-NonInteractive", "-Command", script] if windows else [shell, "-c", script]

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    env = dict(os.environ, XDG_CACHE_HOME=str(root/"cache"))
    # Hide the runner's Node from the skill. The actions runtime is not affected.
    if windows:
        env["ATELIER_PORTABLE_NODE"] = "1"
        env["PATH"] = os.environ["SystemRoot"] + r"\System32"
    else:
        env["PATH"] = "/usr/bin:/bin"
    for i in range(2):
        project = root / ("空白 作品 " + str(i))
        project.mkdir()
        if i:
            env["ATELIER_OFFLINE"] = "1"
            env["HTTPS_PROXY"] = "http://127.0.0.1:1"
        d = json.loads(subprocess.check_output(args, cwd=project, env=env, timeout=360))
        assert d["version"] == version and d["ok"] and d["scopeAudit"] and d["exactStyles"], d
        assert d["source"] == ("cache" if i else "download"), d
        print(d["platform"], d["node"], d["source"], d["sha256"], flush=True)
        tool = [d["nodePath"], d["entry"]]
        result = json.loads(subprocess.check_output(tool + ["styles", "水墨 × 木刻", "--exact"],cwd=project))
        assert [m["id"] for m in result["matches"]] == ["ink","ukiyo-e"]
        assert not list(project.iterdir())
        if not i:
            previous = tool
        assert previous == tool
