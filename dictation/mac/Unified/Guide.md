# Logios for Mac

This local beta runs on Apple silicon with macOS 27 or later. It is ad hoc signed and has no Apple notarization. Windows and WSL2 are untested.

Quit the older dashboard, Logios Dictation and Typo Bouncer before opening Logios.app. They can compete for the same profile or keyboard shortcuts.

## Set up manually

1. Choose **This Mac** to use the dashboard, local tools or any existing service you can reach. Choose **Mac + Linux server** to prepare a second machine. You don’t need an AI account, a coding agent, Node.js or npm. **Skip setup** opens Home immediately.
2. Choose **Set up manually** on this Mac or **Choose tools** after checking Linux. Leave AI tools on **Skip** for a plugins-only setup. Select the plugins you want. To use only notes, choose **Skip setup**. **Walk me through it** is a short tour of notes, shortcuts and connections.
3. In **Details**, use **Use existing service** for anything already running. A connection does not import data, move an app or install a second copy. Review each destination. Selecting an install here only prepares instructions.
4. Choose **Review plan**. Open each existing connection, enter credentials privately and test it. Choose **Resume setup** in Settings to return to the review. Use **Back** to edit the plan. After restarting, **Settings → Setup planner** starts a fresh plan. Saved connections remain. **Settings → Setup tour** reopens the short tutorial.

The menu bar icon opens your dashboard, proofreading tools and dictation controls. Closing the dashboard window leaves the menu running. The app clears its local chat cache on quit. Pinned notes and connections persist. Choose **Quit Logios** to stop the private dashboard.

## Add a Linux computer

Choose **Mac + Linux server**. Start with **Set up a spare computer** for an Ubuntu Server USB walkthrough, **I already have Linux** to pair on your home network, **Use Tailscale** for a private network, or **I already have SSH access** for a configured SSH alias or user@host. The Ubuntu download stays separate. You choose the disks and control all writes.

### Over Tailscale

1. Choose **Use Tailscale**. [Connect both machines to the same tailnet](https://tailscale.com/docs/how-to/quickstart). Leave public access off.
2. Paste the login you already use in Mac Terminal, such as `ssh workshop`. Logios keeps the saved name so your SSH settings supply the right username, key and port. You can also enter `sam@workshop` or `sam@100.101.102.103` with your own details. Choose **Find my Tailscale address** for help.
3. Choose **Check connection and hardware**. Approve the correct target on your Mac. When connected, choose **Choose tools**.

Already have private service URLs? **Use existing services** skips the Linux check and changes planned Linux installs to connections. Choose your tools, then enter their addresses in Settings. No SSH login is required for those connections.

### If the check stops

- **First connection** — Compare the OpenSSH key type and fingerprint in person before accepting the server on your Mac. [Tailscale SSH](https://tailscale.com/docs/features/tailscale-ssh) uses a separate identity. Confirm that identity independently. Stop on any unexpected change.
- **Login rejected** — Use the saved SSH name that works in Terminal. Complete any private Tailscale sign-in there. Logios needs noninteractive access. A password-only login needs a key, local pairing or authorized Tailscale SSH.
- **Python** — The Linux account needs `python3` version 3.9 or later in its SSH environment. The command in Logios checks this without installing anything.

Use **Try again** after a fix. **Plan without checking** lets you review choices when the server is offline. Verify access before installing.

### USB and local pairing

Back up the laptop and USB stick first. Flashing erases the selected stick. Ubuntu can erase the selected laptop disk. Check the device name and capacity before each write. Use a separate writable drive for the pairing helper if the installer stick is read-only.

For an existing SSH login, verify the host fingerprint on Linux before accepting it in Terminal. The hardware check needs key access without interactive prompts and Python 3.9+. If you need a key, choose **Change method → I already have Linux**. A failed check is not permission to install elsewhere.

On a trusted home network, save logios-pair.py from the Mac app to a writable USB drive. If offered several addresses, choose the Mac address on the laptop’s network. On Linux, run `python3 -I logios-pair.py` from its folder as your regular user. Verify the Mac key ID and enter the six digits on the Mac within five minutes. The helper expires after 30 minutes. Use a new file if you change networks or restart pairing. Allow local network access if prompted. Pairing uses private IPv4, UDP 43726 to the Mac and SSH on port 22 to Linux. No router port forwarding is required.

The Mac saves a dedicated key and the server identity in its private Logios profile. The SSH login persists after setup. To revoke it on Linux, remove only the matching line ending in Logios-<Mac key ID> from ~/.ssh/authorized_keys. Revoke older keys after re-pairing. If the address changes, pair again or use a separately configured SSH alias. Hardware checks are read-only estimates. Check actual disk space and laptop sleep behavior before relying on a server.

To reconnect after quitting, choose **I already have SSH access**, enter the exact paired user@address and check again. A new helper replaces a pending one. If the code expires, rerun the helper before its 30 minutes are up. If the host key changes, stop and check the laptop in person.

## Install a new stack only if needed

Skip this section when reusing an existing service. Docker services have their own dashboard. Bundled Ollama, Hermes and speech are private to the stack. For the Mac menu, use a separately reachable provider or a local option. Do not expose internal ports to make the two dashboards share data.

1. In **Review**, choose the machine under **Docker setup**. Choose **Save installer folder** and pick a private location. Logios creates a new **Logios Setup** folder and selects it in Finder. In Terminal type `cd` followed by a space, drag that folder in and press Return. Keep it for reconnecting. If needed, use **Extract by hand** in the guide.
2. Check Python 3.9+ on the Mac and target, Docker with Compose on each install target and the terms in LICENSES.md. For the full starter stack allow about 20 GB free on the Docker disk and 12 GB available RAM. Optional apps need more. Check laptop sleep settings.
3. Work through one target at a time. Run the displayed commands individually on the Mac. The CLI word `agent` selects JSON output and needs no AI. First run **plan**. Check the host, existing installation flag, services, ports, downloads and issues. If a stack exists, stop and use its saved configuration or connect to its services. For a conflict, change the plan before proceeding. Never change targets to work around an SSH error.
4. Only after a successful plan and your approval, run **apply** with the same flags. Check **status** for `running` and `up`. For a partial install, check status and the reported issue first. Repeat the same plan and verify the saved selection before retrying. Keep existing volumes and credentials.
5. Run **connect** privately. Keep Terminal open for SSH. Claim each new app account and test one feature at a time in that dashboard. Repeat **connect** to reopen it later.

## Add your inboxes

In **Settings → Mail**, choose Gmail, iCloud Mail, Fastmail or manual IMAP. For a manual setup, enter the host without a port. Use a distinct label such as Work, enter your login and app password privately, then choose **Test and save**. The account must allow password-based IMAP over TLS on port 993. OAuth-only accounts are unsupported.

Choose **Add another inbox**. Pick a different provider or reuse a previous server. Enter fresh credentials for each inbox. Up to 20 inboxes can appear together. Labels help you filter them in Mail. Use **Edit** to update a label or password. Disconnecting one inbox leaves the others connected.

Outgoing mail is optional on each account. Logios checks SMTP over TLS on port 465 without sending. The iCloud preset is incoming only. When editing an existing inbox, check **Update outgoing mail settings** to replace its saved SMTP settings. Sending requires a separately trusted iPhone. Mail AI is a separate choice.

## Choose AI tools

Choose separate providers for chat and email. For example, use Hermes for chat and Ollama for email. Email AI adds a read-only Mail connection by default. Choose the exact models in **Settings → AI defaults** and save. Only use a trusted Hermes profile with tools disabled for mail. In **AI tools → Dictation**, choose **Install on Linux** to plan server transcription, **Whisper on this Mac** to keep audio local or **Use existing service** to connect your own endpoint. Choose where to install each supported service in **Details**. You can also connect an existing service. If you switch back to Mac only, Logios clears server installs without moving them to your Mac. Each Docker host gets its own dashboard. Its settings and data stay separate from the Mac app. Ollama and Hermes install together. Model downloads are optional.

ChatGPT is optional. To use it, choose **Settings → AI defaults → Connect ChatGPT plan** and continue in your browser. Approve plan usage, return to Logios and choose a model for each task. Save to apply. Chat, photos, widgets and email have separate choices. Selected requests go to OpenAI and count toward your plan. Disconnect to clear local tokens and switch those tasks off. Your other models keep working.

## Optional agent help

Expand **Get help from my AI agent** for advice on the current step. Keep passwords, pairing codes and the helper file private. For a complete handoff, review the plan, including any SSH address you entered. Choose **Copy setup plan** and paste it into your coding agent with terminal access on this Mac. The app does not contact the agent or start installs. The agent can extract the included Logios.app/Contents/Resources/Logios-Setup.zip to a private folder and follow AGENTS.md. Keep the app open while your agent works. For plugin cards the plan includes the temporary dashboard port. The bundled helper can test and save cards with your approval. Copy a fresh plan after a restart. Check the target, downloads, costs and proposed changes before approving. Enter passwords and keys privately in Logios. Revisit **Settings → Setup planner** to adjust your choices during this session.

## Services

Open Settings to connect or disconnect services, choose AI models and manage dashboard cards. Logios uses the local Rust beta profile at ~/.local/share/logios-rust. It can contain credentials and messages stored unencrypted on disk. Keep it private and use test accounts.

Choose **+ Custom** to make a shortcut, a health check or a JSON card without writing any code. For a JSON card, enter a service URL and a check URL on the same origin. Use **Find fields** or type up to six mappings such as **Running = stats.running**. Review the data and choose **Test and save**.

Open a saved card and choose **Share plugin template** to copy its JSON. Check names and mappings before sharing. In **+ Custom → Import plugin template**, paste the JSON and choose **Load template**. Review each field, supply your own trusted URL and optional credential, then save. Templates cannot supply destinations, credentials or executable code.

## Typo Bouncer

Select text in another app and press **Control-Command-G** or choose **Proofread Selection** or **Improve Sentences** from the menu. Allow Accessibility when prompted and retry. Review the changes, then copy or apply them. Logios checks that the original field and selection still match before pasting.

Apple Intelligence is the default. To use your own AI, connect Ollama, an OpenAI-compatible provider or ChatGPT in Settings. Choose **Writing Model → Choose Logios Model** in the menu and verify the provider address. Each request sends selected text to the provider you confirm. Switch back to **This Mac** at any time. Relaunching resets proofreading to this Mac. The standalone Typo Bouncer app remains independent.

## Dictation

Use **Control-Shift-Space**, hold Fn if enabled, or choose **Start Dictation**. Allow microphone access the first time. Choose your engine in the menu. **Mac only** requires whisper-cli in a Homebrew bin directory and a local model at ~/.cache/whisper/ggml-small.bin. These are separate downloads. Apple Intelligence handles writing assistance, not speech recognition.

For **Dashboard dictation service**, connect Dictation in dashboard settings and confirm the address in the Mac menu. Each recording goes to this provider until you change the mode. Re-select the service after changing its address. The two paired server modes use the existing Logios Dictation pairing and certificate. Choose Mac only to keep recordings local. The dictionary and pairing are shared with Logios Dictation. Audio sample storage is opt-in.
