"""Rebuild the transfer list from the Git index after reviewing the staged diff."""

from hashlib import sha256
from pathlib import Path
from check_publication import checked_files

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
    "scripts/rust_beta.py",
    "backend/src",
    "src",
    "server/catalog.json",
    "public",
    "deploy",
    "installer",
]
entries = []
for name, data in checked_files(root, paths):
    if name == "installer/server.sha256":
        continue
    path = root / name
    if path.is_symlink() or path.resolve() != path:
        raise SystemExit("Unexpected symlink: " + name)
    entries.append(sha256(data).hexdigest() + "  " + name + "\n")
(root / "installer/server.sha256").write_text("".join(entries))
