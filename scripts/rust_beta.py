"""Package the native dashboard, its embedded frontend and license notices."""
import argparse
import hashlib
import json
from pathlib import Path
import os
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CARGO = ROOT / "backend"
APP = "Logios/Logios Files/"


def rust_notices(metadata):
    # Include the upstream license texts from the exact crates used for this target.
    texts = {}
    packages = []
    for package in metadata["packages"]:
        if package["source"] is None:
            continue
        name = package["name"]
        version = package["version"]
        label = f"{name} {version}"
        base = Path(package["manifest_path"]).parent
        files = [p for p in sorted(base.iterdir()) if p.is_file() and p.name.upper().startswith(
            ("LICENSE", "LICENCE", "COPYING", "NOTICE", "COPYRIGHT"))]
        declared = None
        if package.get("license_file"):
            declared = (base / package["license_file"]).resolve()
            if base not in declared.parents or not declared.is_file():
                raise ValueError(f"Check declared license file for {label}")
            if declared not in files:
                files.append(declared)
        terms = package["license"] or "see license file"
        # Some crates offer Apache-2.0 in Cargo.toml without shipping a
        # separate text. A full copy of Apache-2.0 accompanies every package.
        if "Apache-2.0" in terms.split(" OR ") and " AND " not in terms:
            terms += " (Apache-2.0 selected, see LICENSE)"
        elif declared is None and not any(
            path.name.upper().startswith(("LICENSE", "LICENCE", "COPYING")) for path in files
        ):
            raise ValueError(f"Check missing license for {label}")
        packages.append(f"{label}  {terms}  https://crates.io/crates/{name}/{version}")
        for path in files:
            text = path.read_text(errors="replace").strip()
            if not text:
                raise ValueError(f"Check empty {path.name} for {label}")
            texts.setdefault(text, []).append(label)
    yield "\n".join(sorted(packages))
    for content, names in texts.items():
        yield "\n" + ", ".join(sorted(names)) + "\n\n" + content


def host_triple():
    return next(line[6:] for line in subprocess.check_output(
        ["rustc", "-vV"], text=True).splitlines() if line.startswith("host: "))


def metadata_for(triple):
    return json.loads(subprocess.check_output(
        ["cargo", "metadata", "--locked", "--offline", "--format-version", "1",
         "--filter-platform", triple], cwd=CARGO))


def build(output, target=None):
    if output.exists():
        raise FileExistsError(output)
    triple = target or host_triple()
    if "apple-darwin" in triple:
        platform, launcher = "mac", "Start Logios.command"
    elif "linux" in triple:
        platform, launcher = "linux", "start.sh"
    else:
        raise ValueError("Choose a macOS or Linux target")
    with tempfile.TemporaryDirectory(prefix="logios-frontend-") as web:
        subprocess.run(["npm", "run", "build", "--", "--mode", platform + "-beta",
                        "--outDir", web], cwd=ROOT, check=True)
        args = ["--target", target] if target else []
        subprocess.run(["cargo", "build", "--release", "--locked", *args],
                       cwd=CARGO, check=True, env=dict(os.environ, LOGIOS_WEB_DIR=web))
        metadata = metadata_for(triple)
        binary = Path(metadata["target_directory"]) / (target or "") / "release/logios"
        notices = "\n\n".join(rust_notices(metadata))
        with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            z.write(ROOT / "scripts/standalone/start.sh", "Logios/" + launcher)
            z.write(binary, APP + "logios")
            z.write(ROOT / "backend/Read me.txt", "Logios/Read me.txt")
            for name in ("LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"):
                z.write(ROOT / name, APP + name)
            z.write(Path(web) / "dependencies.txt", APP + "Frontend licenses.txt")
            z.write(ROOT / "node_modules/dejavu-fonts-ttf/LICENSE", APP + "Font license.txt")
            z.writestr(APP + "Rust licenses.txt", notices)
    with zipfile.ZipFile(output) as z:
        if z.testzip() is not None:
            raise ValueError("Archive verification failed")
    checksum = hashlib.sha256(output.read_bytes()).hexdigest()
    with Path(str(output) + ".sha256").open("x") as f:
        f.write(checksum + "  " + output.name + "\n")
    print(triple, output.stat().st_size, "bytes", output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--target")
    parser.add_argument("--notices-only", action="store_true")
    opts = parser.parse_args()
    if opts.notices_only:
        metadata = metadata_for(opts.target or host_triple())
        with opts.output.open("x", encoding="utf-8") as f:
            f.write("\n\n".join(rust_notices(metadata)))
    else:
        build(opts.output.resolve(), opts.target)
