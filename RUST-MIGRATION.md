# Rust dashboard migration

The native server lives in `backend/`. It serves the existing React application and embeds the production web assets and two DejaVu Sans fonts. The release executable requires no JavaScript engine, package manager or Rust installation on the user's computer. The source build still uses npm and Vite. The Python installer, app clients and external tools such as Ollama, Whisper and n8n remain separate.

## Where to start

- `backend/src/main.rs` contains HTTP routing, origin checks, the desktop launcher and process startup. `store.rs` manages the owner key, one-use sign-in tickets, profile locks and atomic writes.
- `services.rs` and `cards.rs` handle probes, credentials and dashboard connectors. The field definitions come from `server/catalog.json`.
- `chat.rs` handles model selection, streaming and cancellation. The loopback setup endpoint accepts an explicit model and a short goal. The response is restricted to catalog feature IDs. A separate save can fill empty chat and mail routes. No task falls back to the first model. `widgets.rs` parses a limited set of text elements and renders images locally.
- `mail.rs` handles TLS inboxes and signed replies. `history.rs` and `import.rs` implement SQLite history and transactional FreeScout imports. The importer supports preview and apply.
- `overview.rs`, `push.rs` and `telemetry.rs` handle snapshots, scheduled work, notification delivery and optional reports. `cli.rs` supplies installer commands.
- The standalone ZIP starts on loopback port 8790 and uses `~/.local/share/logios-rust`. The source wizard uses its own preview profile. No automatic import from an older beta takes place. Keep credentials and saved messages in private folders. They are stored unencrypted on disk.

The installer and Compose board use the Rust server. The old JavaScript implementation and previous packagers remain in the checkout for comparison and tests. The release dashboard and server transfer exclude that JavaScript backend. Use `logios report --watch` with the native binary on the reporting machine.

## Reproduce the checks

Use a clean checkout, stable Rust with Cargo, Node 24+ with npm, Python 3.9+, Chrome and OpenSSL. Run from the repository root. Keep temporary profiles outside the checkout.

```sh
npm ci
npm run build
cargo build --manifest-path backend/Cargo.toml --release --locked
cargo fmt --manifest-path backend/Cargo.toml --check
cargo clippy --manifest-path backend/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path backend/Cargo.toml --locked
export LOGIOS_RUST_BINARY="${CARGO_TARGET_DIR:-$PWD/backend/target}/release/logios"
npm test
python3 -m unittest discover tests
node scripts/installer_assets.mjs --check
node tests/connections-ui.mjs
node tests/setup.mjs
```

The test programs use disposable profiles. The Rust test harness redirects connector calls to a loopback fixture and uses local TLS mail servers with a temporary trust anchor. The ignored fixture entry point in Cargo is launched by these Node tests. The release binary contains none of those overrides. Some unit tests still exercise the legacy JavaScript directly. The overall npm count includes those tests.

To test a desktop build, choose a new output name and run the commands below. Packaging rebuilds the executable with the platform-specific sign-out guidance. Rebuild normally before testing the full setup wizard again.

```sh
python3 scripts/rust_beta.py /tmp/Logios-preview.zip
node tests/mac-beta.mjs /tmp/Logios-preview.zip
```

On Apple silicon with the macOS 27 SDK, package the combined app from the Mac dashboard ZIP and its checksum. The native tests run the packaged Rust helper with an isolated profile, local fixtures and a WebKit window. The optional Apple Intelligence check uses a fixed sample. These checks do not capture the microphone or a selection from another app.

~~~sh
dictation/mac/Scripts/check
dictation/mac/Scripts/build-unified /tmp/Logios-preview.zip /tmp/Logios-app.zip
dictation/mac/Scripts/check-unified /tmp/Logios-app.zip

# Optional drag-to-Applications installer from the same signed ZIP
tools=$(mktemp -d "$TMPDIR/logios-tools.XXXXXXXX")
python3.13 -m venv "$tools"
"$tools/bin/python" -m pip install dmgbuild==2.0.0
PATH="$tools/bin:$PATH" dictation/mac/Scripts/build-dmg /tmp/Logios-app.zip /tmp/Logios-app.dmg
dictation/mac/Scripts/check-dmg /tmp/Logios-app.zip /tmp/Logios-app.dmg
~~~

The DMG check verifies both checksums and ad hoc signatures, mounts the disk read-only, compares the bundles and copies the app to a temporary Applications folder. It leaves the installed app alone.

## Verification still needed

The Apple silicon build ran locally. Linux x86-64 and ARM64 were cross-compiled for musl. Check the launcher, private terminal link, saved notes, idle RSS and shutdown on both architectures. Test the Docker image, first installation and restore on an isolated host when one is available. Windows and WSL2 are untested. The current native source uses Unix filesystem permissions.

Before public release, check notifications on a signed Apple device and with browser push, provider-specific behavior using test accounts, a real model download and sustained memory use with large inboxes. Check distribution notices and signing. The Mac preview has no Apple notarization. Neither the beta ZIPs nor the branch are a deployment.
