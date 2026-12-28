"""Package a precise allowlist. Reject unknown members and symlinks."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys


def pack(kind, src, dst, entries):
    if kind not in ("plugin", "chat", "skill", "local", "account"):
        raise ValueError("Unknown archive type")
    prefix = "atelier/" if kind == "skill" else ""
    members = set()
    if src.is_symlink():
        raise ValueError(src)
    for file in src.rglob("*"):
        if file.is_symlink():
            raise ValueError(file)
        if file.is_file():
            members.add(file.relative_to(src).as_posix())
    if members != set(entries) or len(entries) != len(members):
        raise ValueError(members.symmetric_difference(set(entries)))
    # Only the separately distributed Skill needs the optional installer.
    if kind == "plugin":
        entries.remove("skills/atelier/scripts/install.cjs")
    dst.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(dst, "x", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name in entries:
            info = ZipInfo(prefix + name, (2026, 12, 25, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            info.create_system = 3
            archive.writestr(info, (src / name).read_bytes(),
                             compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(dst) as archive:
        if archive.testzip():
            raise RuntimeError("ZIP verification failed")


if __name__ == "__main__":
    pack(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4:])
