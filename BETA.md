# Logios beta

**Windows and WSL2 have not been tested in this beta.** Start on a Mac or Linux machine you control. Keep Logios private and use test data first.

## Try it

**Rust dashboard preview** — Extract the ZIP for your processor into a private folder. The dashboard can start offline without a JavaScript runtime or package manager. The Apple silicon build has been run locally. Both Linux builds need runtime testing.

- **Mac** — Double-click **Start Logios.command** to open Home.
- **Linux** — Run `sh start.sh` in the extracted Logios folder. Open the private terminal link on the same computer within one minute. Run the command again for a fresh link.

Pin a note, stop with Control-C and reopen to check that the note is still there. Use the gear to connect existing services. The default local port is 8790. The Rust preview uses `~/.local/share/logios-rust`. Stop any previous beta before you start it. Use a test account and keep this directory private.

**Full source ZIP** — Use this for Docker, SSH, native clients or development. The ZIPs include no notarized apps, Docker images or model weights.

1. Extract the entire ZIP and follow [Start here](README.md#start-here). For a quick first look, choose **Dashboard only** with a current stable Rust toolchain, Node.js 24+ with npm and Python 3.9+. You can skip all accounts and model downloads.
2. Open the dashboard, enter a quick note and visit **Settings**. Use browser Back to return to the note. On a phone, tap **Home** to leave full-screen chat.
3. For Docker, pick the services you want and check their status. Claim new app accounts privately. A reachable service still needs its own setup. Test chat with a selected model and try a short recording before relying on dictation.

## Platform coverage

| Target | Checked | Still to check |
| --- | --- | --- |
| Rust dashboard on Apple silicon | Chrome sign-in, offline restart, sign-out, rendering, saved notes, installer handoff, connector settings and phone-width layouts | Finder launch on a second Mac and real providers |
| Rust dashboard on Linux | Cross-compiled standalone x86-64 and ARM64 executables | Native launch, terminal sign-in, memory and persistence on each architecture |
| Rust Docker stack | Installer unit tests and transfer manifest | Image build, fresh installation, backup and recovery |
| Windows and WSL2 | Untested | Installation and day-to-day use |
| iPhone dashboard and widget | Simulator builds and the app’s first connection screen | Pairing, alerts and widget updates on a signed physical device |
| Dictation clients | Mac build and local checks, Flutter tests, Android debug build and iOS simulator build | Recording and transcription with your microphone and paired service |

The mail tests use two local TLS inboxes and a local outgoing mail service. They check signed replies, threading and rejection of repeat sends. Chat and photo tests use simulated providers. Browser registration uses synthetic keys. Live delivery has not been verified. Verify delivery to an inbox and device you control before depending on alerts or replies.

## Upgrades and feedback

Keep the previous source folder and [back up the stack](README.md#stack-backups-and-restore) before changing an existing installation. Store the recovery key separately. If Docker runs out of network ranges, review its networks and address pools with the host owner. Retry the same project after capacity is available. Logios does not prune networks.

For feedback, include the ZIP filename or commit, operating system, installation mode, selected services and steps to reproduce. Describe what you expected and what happened. Leave out personal messages, addresses, screenshots with private data, keys, configuration files and raw logs.
