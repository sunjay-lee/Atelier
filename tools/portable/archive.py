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
                if path.is_symlink() or not path.is_file() or path.resolve() != path.absolute():
                    raise ValueError(source)
                content = path.read_bytes()
                info = tarfile.TarInfo(name)
                info.size = len(content)
                info.mode = 0o644
                tar.addfile(info, io.BytesIO(content))
