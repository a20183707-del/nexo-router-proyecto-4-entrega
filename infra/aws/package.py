"""Package Nexo for Lambda from locked dependencies, with the staging tree outside the repo."""
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

repo = Path(__file__).resolve().parents[2]
aws_dir = repo / "infra/aws"
target = Path(sys.argv[1]).resolve()
target.parent.mkdir(parents=True, exist_ok=True)

with tempfile.TemporaryDirectory(prefix="nexo-lambda-") as temporary:
    stage = Path(temporary)
    for name in ("package.json", "package-lock.json"):
        shutil.copy2(aws_dir / name, stage / name)
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        raise RuntimeError("npm is required")
    subprocess.run([npm, "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"],
                   cwd=stage, check=True)
    with ZipFile(target, "w", ZIP_DEFLATED) as archive:
        for entry in sorted(stage.joinpath("node_modules").rglob("*")):
            if entry.is_file():
                archive.write(entry, entry.relative_to(stage).as_posix())
        for relative in ("server/api.mjs", "server/request-cache.mjs", "infra/aws/lambda.mjs"):
            archive.write(repo / relative, relative)
        for entry in sorted(repo.joinpath("core").rglob("*.mjs")):
            archive.write(entry, entry.relative_to(repo).as_posix())
