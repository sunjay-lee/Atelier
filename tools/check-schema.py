"""Opt-in conformance check against the pinned Agent Plugins 1.0.0 schema."""
import hashlib
import json
import sys
from pathlib import Path
from urllib.request import urlopen

import jsonschema

URL = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
SHA256 = "0a4aad95ce337878ad38802ebf0daa3fde76abe3f65400c86bcbb1ec0b3ab883"
ROOT = Path(__file__).resolve().parents[1]


def main():
    if len(sys.argv) == 2:
        schema = Path(sys.argv[1]).read_bytes()
    else:
        with urlopen(URL, timeout=20) as response:
            schema = response.read(100000)
    if hashlib.sha256(schema).hexdigest() != SHA256:
        raise ValueError("Unexpected schema digest. Review the source before updating the pin.")
    for name in ("atelier", "atelier-chat"):
        manifest = (ROOT / "plugins" / name / "plugin.json").read_bytes()
        jsonschema.validate(json.loads(manifest), json.loads(schema))
        print(f"{name} conforms to {URL}")


if __name__ == "__main__":
    main()
