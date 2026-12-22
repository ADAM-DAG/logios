# Logios

A single-owner dashboard for a private server. Run a local AI assistant, read mail, dictate a message and see which services are reachable. The web app, SwiftUI dashboard, Mac push-to-talk app, Flutter recorder and speech servers live here together.

**Private installation preview.** Keep the board behind localhost or a private HTTPS endpoint. It is not designed for public exposure or multiple users.

## Try it on a Mac

With Node.js 24 or newer and npm installed, double-click `preview.command` or run `bash preview.command` in Terminal. Open the address it prints and paste the access key. This runs the dashboard locally with empty connections. Use the gear to connect services. Press Control-C to stop. Preview data lives in `~/.local/share/logios-preview`. Set `PORT` or `LOGIOS_HOME` before launch to override.

## Install on a fresh host

Use Python 3.9+, Docker Engine with Compose v2 or newer, and access to the internet for image and model downloads. Start with Linux x86-64. The same commands target Docker Desktop on a Mac and Linux containers under WSL2. Those platforms still need full install tests. Allow roughly 20 GB of free Docker disk space and 12 GB of available memory for the full selection. CPU inference can be slow.

From a checkout, run these in a private terminal.

```sh
python3 logios.py install
python3 logios.py key
```

Press Return at the prompt for the whole stack. Or enter a comma-separated selection like `ai,voice` or `core` for the board only. For unattended setup use `python3 logios.py install --services ai,voice,automation`. This builds Logios and fetches independent upstream images and models. It never imports existing accounts or workflows.

1. Open [Logios](http://localhost:8787). From another machine use an SSH tunnel, e.g. `ssh -N -L 8787:127.0.0.1:8787 -L 5679:127.0.0.1:5679 user@server`. Keep that shell open. Change the local ports if already occupied.
2. Enter the key from the server. Open **Your services**, then **Refresh** after first startup. Hermes initializes its profile and n8n runs database migrations. Both can take several minutes. Mail is optional.
3. Choose **Open dashboard**, then **Ask**. Enter a message or click the waveform to transcribe a short audio file. The first transcription downloads Whisper base. Review the transcript before sending it.
4. If you enabled automation, open [n8n](http://localhost:5679) over the tunnel and create its separate owner account immediately. Add an n8n API key in Services to see an active workflow count. The editor manages your workflows. No personal automations are imported.

| Command after `python3 logios.py` | Effect |
| --- | --- |
| `status` / `check` | List containers / probe configured services |
| `stop` / `start` | Stop or rebuild and resume the selected stack with existing volumes |
| `update` | Rebuild after you update the checkout. Back up first. Existing Hermes profiles are preserved. |
| `model` | Retry the local model download if installation was interrupted |
| `key` / `rotate` | Show or replace the owner key. Rotation invalidates web sessions and native sign-ins. |
| `provision` | Load optional private SMTP and Apple files into the board volume |

If an install fails after writing configuration, fix the error, run `start`, then `model` if AI was selected. The default project is `logios`. To isolate a second install, set a unique `LOGIOS_CONFIG` directory and `LOGIOS_PROJECT` name and unused `LOGIOS_PORT` and `LOGIOS_N8N_PORT` **for every command**. Keep the configuration directory outside the checkout. Docker volumes and images live on the Docker host even when the checkout is on another disk.

## What connects

- **AI** starts Hermes Gateway and Ollama with Qwen3 4B Instruct. The initial API tool selection is empty. Chat is text-only. Replies can be resumed for ten minutes while the board stays up. The board does not automatically give the agent access to the host, your mailbox or coding sessions.
- **Voice** runs CPU Whisper. The [GPU service](dictation/server/README.md) is a separate optional Linux deployment for CUDA and Tailscale, with Nano and 2B models. Its installation can restart an existing user service only with explicit replacement. Choose one endpoint per client.
- **Mail** connects to one existing IMAP account over TLS on port 993. Use an app password where supported. It displays the latest 25 messages and reads up to 256 KiB per message. Unread goes to Need you. The briefing lists unread items. Flags, triage and reply drafts stay local. Model-assisted rewriting and summaries use the configured Ollama endpoint on request. No FreeScout database, OAuth setup, mail hosting or historical sync is included.
- **Sending** is disabled unless you install `smtp.json` in the private configuration directory with string fields `host`, `user`, `password` and `from`, then run `provision`. SMTP uses TLS on port 465. Open Drafts on iPhone, compare the shown phone ID and run `python3 logios.py trust --phone PHONE_ID` on the server. Only a signed action from that phone can send a saved reply. Use `revoke` to remove trust. A reply is sent via SMTP without syncing a Sent folder.
- **Machines** shows the runtime's CPU, memory, disk and service health. Inside Docker these are container-visible metrics. Limits are manual. There is no scraping of provider sign-ins, automatic quota feed or Tailscale inventory.
- **Code** can show read-only T3 thread metadata. For a Mac preview set `LOGIOS_T3_DIR` to a trusted T3 data root. For Docker, use Node 24+ on the T3 host to run `node server/report.mjs` periodically. It reads T3's internal SQLite schema and exports titles, links, models and activity to `~/.config/logios/reports/threads.json`. Set `LOGIOS_REPORT_DIR` in stack.env to the absolute dedicated reports directory on the Docker host and run `start`. The board runs as UID 1000 and needs read access. Never mount your entire T3 home. Reports older than five minutes are marked stale. Token charts have no provider data in this preview.

## Phones and push

Use a private reverse proxy with a trusted TLS certificate and the original Host header. Forward to 127.0.0.1:8787, allow long chat requests and disable response buffering for SSE. Set `LOGIOS_ORIGIN=https://your-private-host` without a trailing slash in the private stack.env and run `start`. Sign in over HTTPS after this change. Only give the key to your own devices.

- [iOS dashboard and optional APNs](apps/ios/README.md)
- [Mac dictation](dictation/mac/README.md) and [Flutter recorder](dictation/mobile/README.md)
- For the Compose voice endpoint, run `python3 deploy/pair.py https://your-private-host` on the server. Transfer the resulting private `voice/logios.pair.json` to the phone. For Mac run `dictation/mac/Scripts/pair YOUR_SSH_HOST --compose` using the default server configuration path. Pair again after TLS leaf renewal. Compose maps all client model and cleanup choices to Whisper base. For the standalone GPU server follow its own pairing instructions.

## Privacy and maintenance

The owner key grants full access. Service credentials, push tokens and drafts are stored in the private board volume, without application-level encryption. Protect the host account, Docker access, local browser profile, devices and backups. The default configuration directory is `~/.config/logios`. It holds stack.env with separately generated service keys. Never post that file, pairing data, raw runtime logs, Docker inspect output or expanded Compose configuration. Use `check` for diagnostics. A private endpoint is still required even with an access key.

The board does not mount Docker's socket. Configured services receive the data sent to them. Hermes and n8n maintain their own histories. Back up the private configuration directory and Docker volumes for the board, agent and workflows together with the services stopped. The models and speech volumes are download caches. Keep your backups encrypted. No installer step removes a volume.

## Development

Run `npm ci`, `npm run build` and `npm test` with Node 24+. The HTTP tests use an isolated temporary state directory and a mock upstream. With a disposable Compose install and Playwright's matching Chromium available, `node tests/ui.mjs` checks onboarding, dashboard tabs, phone layout and sign-out. It writes screenshots to ignored build output. Never run it against a personal inbox. See the client READMEs for platform checks.

License selection for the new platform is pending. No new redistribution license is granted. Existing notices and licenses in the dictation directories apply to those components. External images, packages, models and trademarks remain subject to their own terms. Review them before a public release.
