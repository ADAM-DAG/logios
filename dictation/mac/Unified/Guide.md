# Logios for Mac

This local beta runs on Apple silicon with macOS 27 or later. It is ad hoc signed and has no Apple notarization. Windows and WSL2 are untested.

Quit the older dashboard, Logios Dictation and Typo Bouncer before opening Logios.app. They can compete for the same profile or keyboard shortcuts. Start with **This Mac** or **Mac + Linux server**, then choose **Set up with my AI agent**. Pick AI tools or leave them off for a plugins-only setup. Choose **Walk me through it** for a three-step tutorial. Pin a note, learn the Mac shortcuts and pick a service to connect. **Skip setup** opens Home without requiring an account. Reopen the walkthrough from **Settings → Setup tour**. The menu bar icon opens your dashboard, proofreading tools and dictation controls. Closing the dashboard window leaves the menu running. The app clears its local chat cache on quit. Pinned notes and connections persist. Choose **Quit Logios** to stop the private dashboard.

## Add a Linux computer

Choose **Mac + Linux server**. Start with **Set up a spare computer** for an Ubuntu Server USB walkthrough, **I already have Linux** to pair, or **I already have SSH access** for a configured SSH alias or user@host. The Ubuntu download stays separate. You choose the disks and control all writes.

Each stage offers **Copy task for my agent**. Review the task and paste it into your own coding agent. It can check prerequisites and help with approved changes where it already has access. Keep passwords, pairing codes and the helper file private.

On a trusted home network, save logios-pair.py from the Mac app to a writable USB drive. If offered several addresses, choose the Mac address on the laptop’s network. On Linux, run `python3 -I logios-pair.py` from its folder as your regular user. Verify the Mac key ID and enter the six digits on the Mac within five minutes. The helper expires after 30 minutes. Use a new file if you change networks or restart pairing. Allow local network access if prompted. Pairing uses private IPv4, UDP 43726 to the Mac and SSH on port 22 to Linux. No router port forwarding is required.

The Mac saves a dedicated key and the server identity in its private Logios profile. The SSH login persists after setup. To revoke it on Linux, remove only the matching line ending in Logios-<Mac key ID> from ~/.ssh/authorized_keys. Revoke older keys after re-pairing. If the address changes, pair again or use a separately configured SSH alias. Hardware checks are read-only estimates. Check actual disk space and laptop sleep behavior before relying on a server.

## Agent setup

Choose separate providers for chat and email. For example, use Hermes for chat and Ollama for email. Email AI adds a read-only Mail connection by default. Choose the exact models in **Settings → AI defaults** and save. Only use a trusted Hermes profile with tools disabled for mail. In **AI tools → Dictation**, choose **Install on Linux** to plan server transcription, **Whisper on this Mac** to keep audio local or **Use existing service** to connect your own endpoint. Choose where to install each supported service in **Details**. You can also connect an existing service. If you switch back to Mac only, Logios clears server installs without moving them to your Mac. Each Docker host gets its own dashboard. Its settings and data stay separate from the Mac app. Ollama and Hermes install together. Model downloads are optional.

ChatGPT is optional. To use it, choose **Settings → AI defaults → Connect ChatGPT plan** and continue in your browser. Approve plan usage, return to Logios and choose a model for each task. Save to apply. Chat, photos, widgets and email have separate choices. Selected requests go to OpenAI and count toward your plan. Disconnect to clear local tokens and switch those tasks off. Your other models keep working.

Review the plan, including any SSH address you entered. Choose **Copy setup plan** and paste it into your coding agent with terminal access on this Mac. The app does not contact the agent or start installs. The agent can extract the included Logios.app/Contents/Resources/Logios-Setup.zip to a private folder and follow AGENTS.md. Keep the app open while your agent works. For plugin cards the plan includes the temporary dashboard port. The bundled helper can test and save cards with your approval. Copy a fresh plan after a restart. Check the target, downloads, costs and proposed changes before approving. Enter passwords and keys privately in Logios. Revisit **Settings → Use my AI agent** to adjust your choices during this session.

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
