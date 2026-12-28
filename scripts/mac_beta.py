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
LAUNCHERS = {"mac": "Start Logios.command", "linux": "start.sh"}


def manifests():
    # Keep npm's pinned versions and integrity hashes for the runtime only.
    package = json.loads((ROOT / "package.json").read_text())
    lock = json.loads((ROOT / "package-lock.json").read_text())
    package.pop("devDependencies")
    package.pop("scripts")
    lock["packages"][""].pop("devDependencies")
    lock["packages"] = {
        k: v for k, v in lock["packages"].items() if not v.get("dev")
    }
    for name, data in (("package.json", package), ("package-lock.json", lock)):
        yield name, json.dumps(data, separators=(",", ":")) + "\n"


def dashboard_files(platform, web):
    """Both downloads use the same allowlist and freshly built frontend."""
    subprocess.run(
        ["npm", "run", "build", "--", "--mode", platform + "-beta", "--outDir", web],
        cwd=ROOT,
        check=True,
    )
    files = subprocess.check_output(
        ["git", "ls-files", "-z", "--", "server", "public"], cwd=ROOT
    ).decode().split("\0")
    yield "dashboard.mjs", SCRIPTS / "dashboard.mjs"
    for name in files:
        if name.startswith("server/"):
            source = ROOT / name
            if (source.resolve() != source or not source.is_file()
                    or (source.suffix != ".mjs" and name != "server/catalog.json")):
                raise ValueError("Unexpected server file " + name)
            yield name, source
    for path in sorted(web.rglob("*")):
        if path.is_symlink():
            raise ValueError("Unexpected build symlink")
        if not path.is_file():
            continue
        name = path.relative_to(web).as_posix()
        if not (
            "public/" + name in files
            or name in {"index.html", "dependencies.txt", "license.txt", "notice.txt", "third-party.txt"}
            or (name.startswith("assets/") and path.suffix in {".js", ".css"})
        ):
            raise ValueError("Unexpected build output " + name)
        yield "dist/" + name, path


def add_notices(z):
    z.write(SCRIPTS / "mac/AGENTS.md", "Logios/AGENTS.md")
    for name in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"):
        z.write(ROOT / name, APP + name)


def build(output, platform="mac"):
    with tempfile.TemporaryDirectory(prefix="logios-web-") as web:
        files = list(dashboard_files(platform, Path(web)))
        with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for name in (LAUNCHERS[platform], "Read me.txt"):
                z.write(SCRIPTS / platform / name, "Logios/" + name)
            add_notices(z)
            z.write(SCRIPTS / "mac/start.mjs", APP + "start.mjs")
            for name, data in manifests():
                z.writestr(APP + name, data)
            for name, path in files:
                z.write(path, APP + name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--platform", choices=LAUNCHERS, default="mac")
    args = parser.parse_args()
    build(args.output, args.platform)
