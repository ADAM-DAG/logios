"""Build the small Mac or Linux dashboard ZIP without bundling credentials or node_modules."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
APP = "Logios/Logios Files/"


def build(output, platform="mac"):
    launcher = {"mac": "Start Logios.command", "linux": "start.sh"}[platform]
    with tempfile.TemporaryDirectory(prefix="logios-web-") as web:
        subprocess.run(
            ["npm", "run", "build", "--", "--mode", platform + "-beta", "--outDir", web],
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
            for name in (launcher, "Read me.txt"):
                z.write(SCRIPTS / platform / name, "Logios/" + name)
            z.write(SCRIPTS / "mac/AGENTS.md", "Logios/AGENTS.md")
            for name in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"):
                z.write(ROOT / name, APP + name)
            z.write(SCRIPTS / "mac/start.mjs", APP + "start.mjs")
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
    parser.add_argument("--platform", choices=("mac", "linux"), default="mac")
    args = parser.parse_args()
    build(args.output, args.platform)
