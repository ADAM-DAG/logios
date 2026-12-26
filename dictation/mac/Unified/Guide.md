# Logios for Mac

This local beta runs on Apple silicon with macOS 27 or later. It is ad hoc signed and has no Apple notarization. Windows and WSL2 are untested.

Quit the older dashboard, Logios Dictation and Typo Bouncer before opening Logios.app. They can compete for the same profile or keyboard shortcuts. Choose **Set up with my AI agent** for instructions to paste into an assistant you already use. Choose **Walk me through it** for a three-step tutorial. Pin a note, learn the Mac shortcuts and pick a service to connect. **Skip setup** opens Home without requiring an account. Reopen the walkthrough from **Settings → Setup tour**. The menu bar icon opens your dashboard, proofreading tools and dictation controls. Closing the dashboard window leaves the menu running. The app clears its local chat cache on quit. Pinned notes and connections persist. Choose **Quit Logios** to stop the private dashboard.

## Services

Open Settings to connect or disconnect services, choose AI models and manage dashboard cards. Logios uses the local Rust beta profile at ~/.local/share/logios-rust. It can contain credentials and messages stored unencrypted on disk. Keep it private and use test accounts.

Choose **+ Custom** to make a shortcut, a health check or a JSON card without writing any code. For a JSON card, enter a service URL and a check URL on the same origin. Use **Find fields** or type up to six mappings such as **Running = stats.running**. Review the data and choose **Test and save**.

Open a saved card and choose **Share plugin template** to copy its JSON. Check names and mappings before sharing. In **+ Custom → Import plugin template**, paste the JSON and choose **Load template**. Review each field, supply your own trusted URL and optional credential, then save. Templates cannot supply destinations, credentials or executable code.

## Typo Bouncer

Select text in another app and press **Control-Command-G** or choose **Proofread Selection** or **Improve Sentences** from the menu. Allow Accessibility when prompted and retry. Review the changes, then copy or apply them. Logios checks that the original field and selection still match before pasting.

Apple Intelligence is the default. To use your own AI, connect Ollama or an OpenAI-compatible provider in Settings. Choose **Writing Model → Choose Logios Model** in the menu and verify the provider address. Each request sends selected text to the provider you confirm. Switch back to **This Mac** at any time. Relaunching resets proofreading to this Mac. The standalone Typo Bouncer app remains independent.

## Dictation

Use **Control-Shift-Space**, hold Fn if enabled, or choose **Start Dictation**. Allow microphone access the first time. Choose your engine in the menu. **Mac only** requires whisper-cli in a Homebrew bin directory and a local model at ~/.cache/whisper/ggml-small.bin. These are separate downloads. Apple Intelligence handles writing assistance, not speech recognition.

For **Dashboard dictation service**, connect Dictation in dashboard settings and confirm the address in the Mac menu. Each recording goes to this provider until you change the mode. Re-select the service after changing its address. The two paired server modes use the existing Logios Dictation pairing and certificate. Choose Mac only to keep recordings local. The dictionary and pairing are shared with Logios Dictation. Audio sample storage is opt-in.
