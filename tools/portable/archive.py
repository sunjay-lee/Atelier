"""Build a portable release from regular files only. No host paths, links or mtimes."""
import gzip
import io
import json
from pathlib import Path
import sys
import tarfile

members = json.load(sys.stdin)
with open(sys.argv[1], 'xb') as out:
    with gzip.GzipFile(filename='', mode='wb', fileobj=out, mtime=0, compresslevel=9) as stream:
        with tarfile.open(mode='w|', fileobj=stream, format=tarfile.USTAR_FORMAT) as tar:
            for name, source in sorted(members.items()):
                path = Path(source)
                # Windows may expand the 8.3 alias of the user's Temp folder.
                # Check the path entries themselves, not spelling equality.
                if not path.is_file() or any(
                    p.is_symlink() or getattr(p.lstat(), "st_file_attributes", 0) & 0x400
                    for p in (path, *path.parents)
                ):
                    raise ValueError(source)
                content = path.read_bytes()
                info = tarfile.TarInfo(name)
                info.size = len(content)
                info.mode = 0o644
                tar.addfile(info, io.BytesIO(content))
