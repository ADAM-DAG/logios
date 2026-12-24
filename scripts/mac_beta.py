"""Build the small Mac dashboard ZIP without bundling credentials or node_modules."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MAC = ROOT / "scripts/mac"
APP = "Logios/Logios Files/"


def build(output):
    with tempfile.TemporaryDirectory(prefix="logios-web-") as web:
        subprocess.run(
            ["npm", "run", "build", "--", "--mode", "mac-beta", "--outDir", web],
            cwd=ROOT,
            check=True,
        )
        files = subprocess.check_output(
            ["git", "ls-files", "-z", "--", "server", "public"], cwd=ROOT
        ).decode().split("\0")
        # Keep npm's pinned versions and integrity hashes. Nothing in the ZIP
        # needs to build, test or compile the frontend on the user's machine.
        package = json.loads((ROOT / "package.json").read_text())
        lock = json.loads((ROOT / "package-lock.json").read_text())
        package.pop("devDependencies")
        package.pop("scripts")
        lock["packages"][""].pop("devDependencies")
        lock["packages"] = {
            k: v for k, v in lock["packages"].items() if not v.get("dev")
        }
        with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for name in ("Start Logios.command", "Read me.txt", "AGENTS.md"):
                z.write(MAC / name, "Logios/" + name)
            for name in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"):
                z.write(ROOT / name, APP + name)
            z.write(MAC / "start.mjs", APP + "start.mjs")
            for name, data in (("package.json", package), ("package-lock.json", lock)):
                z.writestr(APP + name, json.dumps(data, separators=(",", ":")) + "\n")
            for name in files:
                if name.startswith("server/"):
                    z.write(ROOT / name, APP + name)
            for path in sorted(Path(web).rglob("*")):
                if not path.is_file():
                    continue
                name = path.relative_to(web).as_posix()
                if not (
                    "public/" + name in files
                    or name in {"index.html", "dependencies.txt", "license.txt", "notice.txt", "third-party.txt"}
                    or (name.startswith("assets/") and path.suffix in {".js", ".css"})
                ):
                    raise ValueError("Unexpected build output " + name)
                z.write(path, APP + "dist/" + name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output)
