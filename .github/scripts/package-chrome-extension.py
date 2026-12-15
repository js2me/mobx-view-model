"""Package the built extension with manifest.json at the root of the ZIP."""

import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

dist = Path("packages/chrome-extension/dist")
version = json.loads((dist / "manifest.json").read_text())["version"]
archive = Path(sys.argv[1]) / f"mobx-view-model-chrome-extension-{version}.zip"

with ZipFile(archive, "w", compression=ZIP_DEFLATED) as output:
    for path in sorted(dist.rglob("*")):
        if path.is_file():
            output.write(path, path.relative_to(dist))

print(archive)
