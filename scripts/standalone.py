"""Package an offline dashboard with Deno's native runtime and the target's widget renderer."""

import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

from mac_beta import APP, LAUNCHERS, SCRIPTS, add_notices, dashboard_files, manifests

ASSETS = SCRIPTS / "standalone"
TARGETS = {
    "mac-arm64": ("aarch64-apple-darwin", "darwin-arm64"),
    "linux-arm64": ("aarch64-unknown-linux-gnu", "linux-arm64-gnu"),
    "linux-x64": ("x86_64-unknown-linux-gnu", "linux-x64-gnu"),
}


def skip_non_runtime(folder, names):
    # Deno tries to parse arbitrary files as modules, embedding build paths
    # in diagnostics. Ship licenses separately and keep only runtime data.
    skip = []
    for name in names:
        path = Path(folder) / name
        if name.startswith(".") or name in {"test", "tests", "docs", "examples", "benchmarks"}:
            skip.append(name)
        elif path.is_file() and path.suffix not in {".js", ".cjs", ".mjs", ".json", ".node"}:
            if name not in {"DejaVuSans.ttf", "DejaVuSans-Bold.ttf"}:
                skip.append(name)
    return skip


def notices(modules):
    installed = json.loads((modules / ".package-lock.json").read_text())["packages"]
    lines = [
        "Logios standalone dashboard",
        subprocess.check_output(["deno", "--version"], text=True).splitlines()[0].split(" (")[0],
        "https://github.com/denoland/deno",
    ]
    for key in sorted(installed):
        folder = modules.parent / key
        package = json.loads((folder / "package.json").read_text())
        name = package["name"]
        lines.append(f"\n{name} {package['version']} ({package.get('license', '')})")
        licenses = [
            p for p in sorted(folder.iterdir())
            if p.is_file() and p.name.lower().startswith(("license", "licence", "notice", "copying"))
        ]
        if name == "web-push":
            lines.append("Unmodified source at https://registry.npmjs.org/web-push/-/web-push-" + package["version"] + ".tgz")
        if name == "@resvg/resvg-js":
            lines.append("Unmodified renderer source at https://github.com/yisibl/resvg-js/tree/v" + package["version"])
        if name.startswith("@resvg/resvg-js-"):
            lines.append("See @resvg/resvg-js above.")
        elif name == "http_ece":
            licenses = [ASSETS / "HTTP-ECE-LICENSE.txt"]
        elif name == "proxy-agent-negotiate":
            lines.append(package["author"] + " • https://github.com/TooTallNate/proxy-agents")
            licenses = [modules / "agent-base/LICENSE"]
        elif not licenses:
            raise ValueError(f"Check license for {name} before distributing")
        lines.extend(p.read_text() for p in licenses)
    return "\n".join(lines)


def package(output, target):
    triple, renderer = TARGETS[target]
    platform, cpu = target.split("-")
    mac = platform == "mac"
    with tempfile.TemporaryDirectory(prefix="logios-standalone-") as temp:
        root = Path(temp)
        app = root / "app"
        app.mkdir()
        for name, path in dashboard_files(platform, root / "web"):
            (app / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, app / name)
        shutil.copyfile(ASSETS / "start.mjs", app / "start.mjs")
        deps = root / "deps"
        deps.mkdir()
        for name, text in manifests():
            (deps / name).write_text(text)
        subprocess.run(
            [
                "npm", "ci", "--omit=dev", "--include=optional", "--ignore-scripts",
                "--no-audit", "--no-fund", "--prefer-offline", "--cpu=" + cpu,
                "--os=darwin" if mac else "--os=linux", "--libc=glibc",
            ],
            cwd=deps, check=True,
        )
        modules = deps / "node_modules"
        addons = [p.parent.name for p in modules.rglob("*.node")]
        if addons != ["resvg-js-" + renderer]:
            raise ValueError(f"Unexpected native modules for {target}: {addons}")
        licenses = notices(modules)
        shutil.copytree(modules, app / "node_modules", ignore=skip_non_runtime)
        # Native rendering requires real paths for its addon and fonts.
        exe = root / "logios"
        subprocess.run(
            [
                "deno", "compile", "--no-config", "--no-lock", "--no-check", "--no-remote",
                "--node-modules-dir=manual", "--self-extracting", "--no-prompt",
                "--allow-read", "--allow-write", "--allow-net", "--allow-sys", "--allow-env",
                "--allow-ffi", *(["--allow-run=/usr/bin/open,/usr/bin/vm_stat"] if mac else []),
                "--include", "dist", "--include", "node_modules", "--include", "server",
                "--target", triple, "--output", str(exe), "start.mjs",
            ],
            cwd=app, check=True,
        )
        with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            z.write(ASSETS / "start.sh", "Logios/" + LAUNCHERS[platform])
            z.write(ASSETS / "Read me.txt", "Logios/Read me.txt")
            z.write(exe, APP + "logios")
            add_notices(z)
            z.write(ASSETS / "DENO-LICENSE.txt", APP + "DENO-LICENSE.txt")
            z.write(app / "dist/dependencies.txt", APP + "Web notices.txt")
            z.writestr(APP + "Runtime notices.txt", licenses)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=TARGETS)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    package(args.output, args.target)
