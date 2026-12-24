"""Rebuild the transfer list from the Git index after reviewing the staged diff."""

from hashlib import sha256
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
paths = [
    ".dockerignore",
    "Dockerfile",
    "LICENSE",
    "NOTICE",
    "THIRD_PARTY_NOTICES.md",
    "compose.yaml",
    "index.html",
    "logios.py",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "vite.config.ts",
    "backend/Cargo.toml",
    "backend/Cargo.lock",
    "backend/build.rs",
    "backend/src",
    "src",
    "server/catalog.json",
    "public",
    "deploy",
    "installer",
]
files = subprocess.check_output(["git", "ls-files", "-z", "--", *paths], cwd=root)
entries = []
for name in sorted(files.decode().split("\0")):
    if not name or name == "installer/server.sha256":
        continue
    path = root / name
    if path.is_symlink() or path.resolve() != path:
        raise SystemExit("Unexpected symlink: " + name)
    data = subprocess.check_output(["git", "show", ":" + name], cwd=root)
    entries.append(sha256(data).hexdigest() + "  " + name + "\n")
(root / "installer/server.sha256").write_text("".join(entries))
