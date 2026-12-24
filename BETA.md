# Logios beta

**Windows and WSL2 have not been tested in this beta.** Start on a Mac or Linux machine you control. Keep Logios private and use test data first.

## Try it

**Standalone dashboard** — Choose Apple silicon, Linux x86-64 or Linux ARM64. Linux requires glibc. Extract the ZIP into a private, writable folder. The dashboard can start offline with no software installation. On first launch, it unpacks its supporting files next to the executable.

**Small dashboard** — Choose this download if you already have Node.js 24+ with npm. Internet access is required on the first run.

Start either edition from the extracted folder.

- **Mac** — Double-click **Start Logios.command** to open Home.
- **Linux** — Run `sh start.sh` in the extracted Logios folder. Open the private terminal link on the same computer within one minute. Run the command again for a fresh link.

Pin a note, stop with Control-C and reopen to check that the note is still there. Use the gear to connect existing services. The default local port is 8790. Both editions use the same profile in `~/.local/share/logios-beta`. Stop one before starting the other.

**Full source ZIP** — Use this for Docker, SSH, native clients or development. The ZIPs include no notarized apps, Docker images or model weights.

1. Extract the entire ZIP and follow [Start here](README.md#start-here). For a quick first look, choose **Dashboard only** with Node.js 24+ and Python 3.9+. You can skip all accounts and model downloads.
2. Open the dashboard, enter a quick note and visit **Settings**. Use browser Back to return to the note. On a phone, tap **Home** to leave full-screen chat.
3. For Docker, pick the services you want and check their status. Claim new app accounts privately. A reachable service still needs its own setup. Test chat with a selected model and try a short recording before relying on dictation.

## Platform coverage

| Target | Checked | Still to check |
| --- | --- | --- |
| Standalone dashboard on Apple silicon | Launched from Terminal with no JS tools on PATH. Chrome sign-in, navigation, sign-out, widget rendering and restart. | Finder launch, Gatekeeper and notarization |
| Standalone dashboard on Linux | Debian 12 containers on Mac with networking off, ARM64 and emulated x86-64. Fresh launch, terminal sign-in, widget rendering and restart. | Native Linux desktop and other distributions |
| Mac with Apple silicon, small ZIP and source | Chrome setup and sign-out. Earlier Docker Desktop startup, ten service checks and Restic recovery. | Real accounts, workloads and model downloads on your host |
| Small Linux dashboard ZIP | Debian 12 containers on Mac with Node 24, ARM64 and emulated x86-64. Fresh install, terminal sign-in, widget rendering and offline restart. Browser checks in Chrome on Mac. | Native Linux desktop and other distributions |
| Linux server | Earlier x86-64 Docker dashboard install, sign-in, navigation and stop | Fresh full stack installation and native ARM server coverage |
| Windows and WSL2 | Untested | Installation and day-to-day use |
| iPhone dashboard and widget | Simulator builds and the app’s first connection screen | Pairing, alerts and widget updates on a signed physical device |
| Dictation clients | Mac build and local checks, Flutter tests, Android debug build and iOS simulator build | Recording and transcription with your microphone and paired service |

The mail tests use two local TLS inboxes and a local outgoing mail service. They check signed replies, threading and rejection of repeat sends. Chat, photo and push tests use simulated providers. Verify delivery to an inbox and device you control before depending on alerts or replies.

## Upgrades and feedback

Keep the previous source folder and [back up the stack](README.md#stack-backups-and-restore) before changing an existing installation. Store the recovery key separately. If Docker runs out of network ranges, review its networks and address pools with the host owner. Retry the same project after capacity is available. Logios does not prune networks.

For feedback, include the ZIP filename or commit, operating system, installation mode, selected services and steps to reproduce. Describe what you expected and what happened. Leave out personal messages, addresses, screenshots with private data, keys, configuration files and raw logs.
