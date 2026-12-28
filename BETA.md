# Logios beta

**Windows and WSL2 have not been tested in this beta.** Start on a Mac or Linux machine you control. Keep Logios private and use test data first.

## Try it

**Combined Mac app** — On Apple silicon with macOS 27 or later, quit any older dashboard, Logios Dictation and Typo Bouncer. Open the DMG, drag Logios into Applications and eject the disk. You can also copy the app from the combined ZIP. Open **Applications → Logios**. Press **⌘,** to open **Dictation**. Edit the shortcut and choose **Test Fn** to verify a press and release without recording. New installations copy text on this Mac for manual paste. Only enable **Paste automatically** if you want to grant [Accessibility](SECURITY.md#what-can-use-the-mac). Choose **Test dictation** to check your chosen engine or **Test dashboard** to check the dashboard separately. Choose **Use for Mac dictation…** to route your shortcut to a running Whisper server. Choose where to run new services, then connect [an AI assistant](dictation/mac/Unified/Guide.md#set-up-with-ai) or choose **Set up manually**. The assistant prepares a plan from your selected tools. Logios checks the plan and runs approved Docker installations. You handle sign-ins privately. Reopen setup from the menu bar icon → **Set Up Logios…**. See the [Mac guide](dictation/mac/Unified/Guide.md) for Tailscale, the per-machine Docker steps, multiple inboxes, recording, proofreading and adding plugins. The shared dashboard profile contains saved settings and pinned notes. The combined app uses a private loopback port and clears its local chat cache when you quit.

**Try setup from chat** — Open **Ask → Set up Logios with AI** on the Mac or the updated server. Try “Set up Gmail for summaries and track my GitHub pull requests”. Choose **Create setup plan**, then open each step to review and save it. Enter passwords only in the connection forms. Outgoing mail and AI summaries each require a separate choice.

**Try Ask** — Open the shield in chat to review access per inbox, action and machine. Try “Mark all GitHub emails about Codex as done”. Review the matches, choose **Mark done** and use **Undo** to reopen them. Expand the results to read a thread or review a draft. Use **Continue search** for older matches. In **Settings → Machines & Stats**, turn on **Share Mac stats** for the selected server. Sharing resumes when you reconnect. Open **Machines** to see both hosts. Updating the app alone leaves the server unchanged.

**Try Mail** — Open **Settings → Services → Mail** and choose **Connect Gmail with Google**. Follow the one-time Desktop client steps, then sign in through your browser. Grant Mail AI access separately if you want it to read Gmail. For Hostinger Mail choose **Add multiple inboxes**, paste a list of addresses and review the destination before entering individual app passwords. Enable outgoing mail per account if you want to send. Choose **Mail → Inbox automation** to sort and draft once or automatically per inbox. Your Mac asks before sending, discarding drafts or moving messages to Trash. Keep external agent mail tools disconnected. Tests use simulated inboxes and a simulated model. Try **Compose**, add To, Cc and Bcc addresses, format a paragraph and attach a file. Save, reopen and choose **Review & send** to check the recipients and attachments. Cancel to leave it unsent. Press Enter to search provider history. Drafts stay in Logios.

**Run on a server** — Choose **Linux server** at welcome to run services there and manage them from this Mac. The server name appears at the top. Use the machine menu to switch dashboards. **Settings → Machines & Stats** controls which machine opens at launch. [Open a running dashboard](dictation/mac/Unified/Guide.md#switch-dashboards) in the Mac window from **Settings → Machines & Stats**. The planner checks and installs the chosen Docker tools on each target after approval. Accounts and data stay separate.

**Linux AI from the Mac** — Choose **ChatGPT → Use ChatGPT on a server** to [connect directly to Logios](dictation/mac/Unified/Guide.md#use-chatgpt-on-linux) on a private server you control. Sign in again after a dashboard restart. To [use ChatGPT with Hermes](dictation/mac/Unified/Guide.md#use-chatgpt-with-hermes-on-linux), enable plan sharing in Nous Portal and verify model coverage. For Hermes, use a device code for Nous, Grok or MiniMax, the private Terminal flow for other providers, or local Ollama. Tests simulate SSH and OpenAI sign-in. Live sign-in, physical pairing and a full Docker installation still need verification.

This build updates the bundled SQLite dependency for [RUSTSEC-2026-0459](https://rustsec.org/advisories/RUSTSEC-2026-0459.html). The local Rust audit still reports maintenance warnings for chrono, chrono-tz, pin-utils, rustybuzz and ttf-parser. Test real providers with non-sensitive data first.

**Rust dashboard preview** — Extract the ZIP for your processor into a private folder. The dashboard can start offline without a JavaScript runtime or package manager. The Apple silicon build ran locally. The Linux x86-64 server ran in isolated containers. The standalone Linux packages still need end-to-end testing.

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
| Combined Mac app | Isolated native sign-in, Mac settings, shortcut registration and conflicts, window re-entry, Apple Intelligence sample, mock speech and editing providers | Installed Finder and Spotlight launch, live microphone, physical Fn and shortcuts, selection and paste in real apps, a real server |
| Rust dashboard on Apple silicon | Chrome sign-in, offline restart, sign-out, rendering, saved notes, installer handoff, connector settings and phone-width layouts | Finder launch on a second Mac and real providers |
| Rust dashboard on Linux | Native x86-64 release build and server tests, cross-compiled ARM64 executable | ARM64 launch, standalone ZIP sign-in, memory and persistence on each architecture |
| Rust Docker stack | Installer tests, transfer manifest, Compose configuration, x86-64 dashboard and speech images running offline with read-only filesystems | Fresh installation, live providers, backup and recovery |
| Windows and WSL2 | Untested | Installation and day-to-day use |
| iPhone dashboard and widget | Unsigned release and simulator builds, local mailbox and chat fixtures, Swift decoding of Rust responses | Pairing, alerts and widget updates on a signed physical device |
| Dictation clients | Mac build and local checks, Flutter tests, Android debug build and unsigned iOS build, six audio formats and offline CPU inference with generated samples | Recording and transcription with your microphone and paired service |

The mail tests use two local TLS inboxes and a local outgoing mail service. They check signed replies, threading and rejection of repeat sends. Chat and photo tests use simulated providers. Browser registration uses synthetic keys. Live delivery has not been verified. Verify delivery to an inbox and device you control before depending on alerts or replies.

## Upgrades and feedback

Keep the previous source folder and [back up the stack](README.md#stack-backups-and-restore) before changing an existing installation. Store the recovery key separately. If Docker runs out of network ranges, review its networks and address pools with the host owner. Retry the same project after capacity is available. Logios does not prune networks.

For feedback, include the ZIP filename or commit, operating system, installation mode, selected services and steps to reproduce. Describe what you expected and what happened. Leave out personal messages, addresses, screenshots with private data, keys, configuration files and raw logs.
