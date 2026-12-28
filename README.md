<p align="center">
  <img src="public/logios-180.png" width="92" height="92" alt="">
</p>

<h1 align="center">Logios</h1>

<p align="center">
  <strong>A personal dashboard for your Mac, your server and your iPhone.</strong><br>
  Read mail, dictate a reply and check on your services from one place.
</p>

<p align="center">
  <a href="https://github.com/ADAM-DAG/logios/releases/tag/v0.9.0-beta.54"><strong>Download the beta</strong></a> &nbsp;·&nbsp;
  <a href="#start-here">Quick start</a> &nbsp;·&nbsp;
  <a href="dictation/mac/Unified/Guide.md">Mac guide</a> &nbsp;·&nbsp;
  <a href="apps/ios/README.md">iPhone setup</a> &nbsp;·&nbsp;
  <a href="SECURITY.md">Privacy</a>
</p>

Logios runs on a computer you control. Start with a quick note on your Mac. Connect an inbox when you want to read mail, or add a Linux server when you want your dashboard to stay online. There's no Logios account to create.

## Start here

| Platform | Download | First step |
| --- | --- | --- |
| **Mac** · Apple silicon, macOS 27+ | [Disk image](https://github.com/ADAM-DAG/logios/releases/download/v0.9.0-beta.54/Logios-0.9.0-beta.54-macOS-arm64.dmg) | Quit older copies, open the DMG and drag Logios to Applications. See the [release notes](https://github.com/ADAM-DAG/logios/releases/tag/v0.9.0-beta.54) for signing status. |
| **iPhone** · iOS 26+ | [Unsigned IPA](https://github.com/ADAM-DAG/logios/releases/download/v0.9.0-beta.54/Logios-0.9.0-beta.54-iOS-unsigned.ipa) | [Sign the app and widget](apps/ios/README.md#unsigned-ipa) or build with Xcode, then pair with a private server. |
| **Self-hosted** · Mac or Linux | [Source ZIP](https://github.com/ADAM-DAG/logios/archive/refs/tags/v0.9.0-beta.54.zip) | Extract the ZIP and run `python3 logios.py` from its root. Choose the machine and review the plan. |

For the source launcher, use Python 3.9+. Building the dashboard locally also needs Node.js 24+ with npm and stable Rust. To run the stack on a Linux server, use [Docker with Compose and SSH](#on-a-remote-linux-server). Windows and WSL2 are untested.

**Try it without an account.** On the Mac, choose **Set up manually**, open **Quick note** and type a line. To try speech, [choose a transcription service](dictation/mac/Unified/Guide.md#dictation) first. You can paste the result yourself without granting Accessibility.

## What you can do

- **Mail** — Read several inboxes, select a group of messages and mark them done. If you ask for a draft, review the account and recipients before sending.
- **Ask** — Connect a local model, a provider or Hermes. The shield in chat shows what the assistant may use. Decide which inboxes it can read and which actions need approval.
- **Dictation and writing** — Hold a shortcut to speak, then paste the transcript or review a correction. Choose local Whisper or a speech server you trust.
- **Home** — Keep notes and service checks together, then pair your iPhone to bring selected widgets with you.

## Keep your dashboard private

Logios is designed for **one owner**. Use localhost, an SSH tunnel or private HTTPS. Keep the dashboard and pairing codes off the public internet.

A remote model can receive the text and photos you send it. A remote speech service receives the audio you choose to transcribe. Automatic paste uses a broad macOS permission. The [security guide](SECURITY.md) explains what Hermes can access, how to revoke a phone and where data goes.

## Explore the project

[Beta checklist](BETA.md) · [Server setup](#on-a-remote-linux-server) · [Connections](#what-connects) · [Backups](#stack-backups-and-restore) · [Development](#development) · [Security reports](SECURITY.md#reporting-a-problem)

Created by **ADAM DAG**. The platform uses [Apache 2.0](LICENSE). Dictation and Typo Bouncer retain their MIT licenses. [Redistribution notes](LICENSES.md) cover third-party software, optional services and model licenses.

<details>
<summary><strong>Full installation and reference guide</strong> · local setup, SSH, services, backups and development</summary>

### Logios.app for Apple silicon

On macOS 27 or later, the [combined Mac beta](dictation/mac/Unified/Guide.md) puts the dashboard, Typo Bouncer and dictation in one app with Dock and menu bar controls. Quit older copies, open the DMG, drag Logios to Applications and eject the disk image. For the ZIP, extract and drag the app into Applications. Launch from Applications, then use Spotlight or the Dock. Close with ⌘W, bring the window back with ⌘0 in Logios or quit with ⌘Q. Choose where new services should run, then [connect ChatGPT, Hermes or another assistant](dictation/mac/Unified/Guide.md#set-up-with-ai) or choose **Set up manually**. Pick your tools and review the plan before Logios installs anything. **Open existing dashboard** can [reconnect to a running server on launch](dictation/mac/Unified/Guide.md#switch-dashboards). Use **Linux server → Use Tailscale** for the [private network guide](dictation/mac/Unified/Guide.md#over-tailscale). Reopen setup from the menu bar icon → **Set Up Logios…**. Press **⌘,** for **Logios → Settings…** to change [global shortcuts](dictation/mac/Unified/Guide.md#keyboard-shortcuts), permissions, speech recognition and startup machine. The Mac controls above the dashboard stay available on a server. Apple Intelligence proofreads on this Mac by default. Local dictation needs a separate Whisper installation. You can also choose your own services. Check the release notes for the signing and notarization status of the exact download.

### Mac and Linux dashboard ZIPs

If you [build a dashboard ZIP](#build-a-dashboard-zip), choose the one for your processor. The native Mac DMG already includes its own dashboard. On Linux, `uname -m` reports `x86_64` or `aarch64`. Extract the entire folder in a private location. The frontend and fonts are built into the executable. It runs offline without Node.js, npm, Deno, Python, Docker or Rust installed. Use test accounts until you have checked your integrations.

- **Mac** — Double-click **Start Logios.command** to sign in and open Home. If Finder blocks the unsigned script, open Terminal in the extracted folder and run `bash "Start Logios.command"`.
- **Linux** — Open a terminal in the extracted Logios folder and run `sh start.sh`. Open the private link in a browser on the same computer within one minute. Run the command again for a new link. The launcher shows links only in an interactive terminal.

Keep the terminal open and press Control-C to stop. The Rust preview listens on `127.0.0.1:8790` and uses a separate profile in `~/.local/share/logios-rust`. Stop any older beta first. Its data stays in its own folder.

### Full source ZIP

The launcher opens on this computer. You can switch between three options.

- **This Mac** (or **This device**) runs the dashboard locally, with optional Docker services.
- **SSH server** prepares a command for a [remote Linux server](#on-a-remote-linux-server), including one you reach over Tailscale.
- **AI agent** gives you instructions to copy into your own coding agent with terminal access to the extracted folder. Leave preferences on **Ask me first** for a guided conversation. The agent asks about your goals, host, models and services and waits for approval before installing. The [agent guide](AGENTS.md) covers verification and recovery.

Extract the entire ZIP into a folder you can keep. The launcher runs a private setup page on this machine. Allow internet access for the first download. There is no Logios cloud account.

1. For a local installation, install [Python 3.9 or later](https://www.python.org/downloads/). To run all services, start [Docker with Compose](https://docs.docker.com/get-started/get-docker/). Building **Dashboard only** from source requires Node.js 24+ with npm for the web build and a current stable Rust toolchain with Cargo. You can also set `LOGIOS_RUST_BINARY` to the absolute path of a prebuilt Logios binary for your machine.
2. On **Mac**, double-click **Start Logios.command**. The **Windows** launcher **Start Logios.cmd** is untested in this beta and expects Docker Desktop with Linux containers for self-hosting. On **Linux**, or if Finder blocks the unsigned script, open a terminal in the extracted folder and run the following command.

   ```sh
   python3 logios.py
   ```

3. Choose **Dashboard only → Start dashboard** to connect existing services. To run services here, choose **Dashboard and services**, select the services and [optional apps](#install-optional-apps) you want, then choose **Install Logios**. On a new installation all extras and model downloads start off. If a runtime is unavailable, open **System details** for install links, start it and choose **Check again**. Reopen the launcher if you installed a new runtime.
4. **Dashboard running** means Logios has started. **Reachable** means a service responded to a health check. Choose **Continue to settings** to see your next steps. On localhost a one-time ticket signs you in. Create each app’s owner account privately on first use. Add an n8n API key to show workflow counts.
5. For chat, open **AI defaults**. Connect your provider or choose a model in your installed stack. Save your choice, then select **Test chat**. With your approval Logios sends a short fixed prompt in a separate session and checks for the expected reply. Provider fees can apply. The test records the route, model name and time of the last pass. Test photos and dictation separately in **Ask**. First transcription downloads Whisper base.
6. You can choose **Open dashboard** at any time. The gear reopens Settings with outstanding steps. The **Use my AI agent** button there also works with an existing installation.

The core stack with starter models needs roughly 20 GB on the Docker host and 12 GB of available memory. Allow extra space for apps, their data and snapshots. Docker images and volumes use Docker's configured disk, even when you extract this folder on an external drive. The dashboard runs natively on Mac. See [platform coverage](BETA.md#platform-coverage) for Docker test results on Apple silicon and x86-64 Linux.

**Dashboard only** keeps running until you press Control-C in its terminal. Data is kept in `~/.local/share/logios-preview`. Rerun the launcher to sign in again. For a private terminal fallback on Mac or Linux use `LOGIOS_HOME="$HOME/.local/share/logios-preview" backend/target/release/logios key`. This is a separate installation from Docker.

**Docker** runs in the background. Reopen setup to resume, change the service selection or stop the stack. Changes preserve the volumes. The installer closes after handoff or after 30 minutes idle. Keep the terminal and its private link to yourself. If a step fails, read the last lines in Terminal, fix the problem and choose **Review setup**. To use different ports set `LOGIOS_SETUP_PORT`, `LOGIOS_PORT` and `LOGIOS_N8N_PORT` before first launch.

## Install optional apps

Open setup locally or [over SSH](#on-a-remote-linux-server). In **Dashboard and services → Optional apps**, choose any combination. **Downloads and licenses** shows the pinned versions. Docker pulls each selected app directly from its publisher. The source ZIP contains no third-party images. You need internet access to install. Check the [terms](LICENSES.md) for your use, particularly for n8n and Vikunja.

Use a trusted, single-owner Docker host. Choose **Open** on the completion screen and claim each administrator account immediately. The dashboard also has **Home → Services** shortcuts. For live cards, open **Settings → Your services → Installed**, then complete the prefilled form. Existing connections stay intact until you change them.

| App | First steps | Default port |
| --- | --- | --- |
| Gitea | Keep SQLite and the server URL. Create an administrator during setup. Add a repository and connect it by `owner/repository`. Git uses HTTP over loopback. SSH, Actions and open registration are disabled. | 28787 |
| Uptime Kuma | Choose SQLite, create an owner and add monitors. Create a status page with slug `home` or change the prefilled URL. Anyone who can reach the page can read its monitor data. | 28788 |
| Vikunja | Register, then use a read-only token for your task card. To use Enkrio instead, leave Vikunja off and connect Enkrio MCP. | 28789 |
| Home Assistant Container | Set up the owner and add devices by address. This bridge-network install has no USB passthrough, privileged mode or host networking. Automatic discovery can be limited. | 28790 |
| Restic | Select **Back up stack** for an encrypted local snapshot. [Save the recovery key](#stack-backups-and-restore) separately. | None |

Reopen setup and choose **Apply changes** to add apps or stop ones you no longer want. Docker keeps their data volumes and cached images. Select a stopped app again to resume it. A saved connection to that local app pauses while it is off. Back up your volumes and config before upgrades, as upstream apps can migrate data.

Web apps bind to loopback. Use [Docker Engine 28 or newer](https://docs.docker.com/engine/network/port-publishing/#publishing-ports) for localhost isolation. Use the generated `*.localhost` links in a compatible browser such as Chrome. [Cookies can cross ports](https://www.rfc-editor.org/rfc/rfc6265#section-8.5), so each app has its own hostname. Other users and processes on the host may reach local ports. Do not expose setup pages or publish these ports to the internet.

The default first app port is 20000 plus the dashboard port modulo 30000. **System details** or `--apps-port` on first install sets the start of the four-port range in table order. Keep the chosen ports free on both ends of an SSH tunnel. The wizard uses a second SSH connection with key or agent authentication for the newly selected apps. For a password-only host or a failed forward, finish setup, close the tunnel and run `python3 logios.py connect --ssh user@server` with the same instance. Leave it open while using the apps.

Agents can run `python3 logios.py agent catalog` to see installable IDs and `python3 logios.py agent services catalog` to see connectors. For example, to install just the Docker dashboard, Gitea and Kuma on a fresh machine, run the following from the extracted folder. For SSH add `--ssh user@server` throughout. To change an existing stack, include **every** service to keep and pass `--reconfigure` to both plan and apply.

```sh
python3 logios.py agent plan --services gitea,kuma
python3 logios.py agent apply --services gitea,kuma
python3 logios.py agent status
python3 logios.py connect
```

Enkrio, GitHub, external email accounts and [Proxmox VE](https://www.proxmox.com/en/products/proxmox-virtual-environment/get-started) use existing services. Proxmox is a hypervisor whose installation can erase disks. For other tools, run them separately and add a [custom connection](#connect-your-tools). The installer only runs reviewed Compose profiles. The dashboard has no Docker socket.

### Stack backups and restore

Enable **Restic** under **Optional apps**. When setup finishes, choose **Back up stack**. Wait for active workflows, imports and updates to finish before confirming. **Running services go offline during the snapshot.** Logios restarts only the containers that were running. It also works with a stopped stack. Allow extra time and disk space for the first backup, especially when you have large models.

From the extracted Logios folder, run these commands to repeat a backup and read back the repository data for verification. For a remote installation append `--ssh user@server` to each command. For a named project also append `--instance NAME`. Use the same target throughout.

```sh
python3 logios.py agent backup
python3 logios.py agent verify-backup
python3 logios.py agent status
```

Check `ok`, `scope` (stack), `snapshot`, `volumes` and any `warning`. The two snapshot IDs should match. Check status again if a service is slow to start. An intentionally stopped stack stays offline. A restart failure needs attention even if a snapshot was saved. The dashboard timestamp is updated when the board was running. The CLI is authoritative for backups made offline.

| Included | Details |
| --- | --- |
| Dashboard | Owner and device state, settings, connections, local mail history and attachments, drafts, notification keys and other board files |
| Automations | The entire [n8n data volume](https://docs.n8n.io/hosting/installation/docker/), including its SQLite database, workflows, credentials and encryption configuration |
| AI and voice | Hermes data, Ollama models and speech cache |
| Apps | Gitea repositories and config, Uptime Kuma, Vikunja database and files, Home Assistant configuration and data |
| Host configuration | `stack.env`, optional `apns.p8`, `apns.json`, `smtp.json` and generated voice pairing files |

Each snapshot includes all existing managed data volumes, even those retained after deselecting an app. Missing required volumes stop the backup. Containers and images are rebuilt from the matching Logios source. Keep a copy of that version. External servers, cloud accounts, remote mailboxes, custom mounts, T3 reports, unrelated host files and the dashboard-only preview need their own backups. The [external Restic card](#report-restic-backups) tracks a separate job.

**Protect two things separately.** The encrypted repository lives in the Docker volume `PROJECT_snapshots` (default `logios_snapshots`). The first backup creates `restic.key` on the Docker host in `~/.config/logios/`, `~/.config/logios-INSTANCE/` or your custom `LOGIOS_CONFIG`. The key stays outside the snapshot. Keep a secure copy of the key and an independent off-site copy of the entire repository while idle. Disk loss can destroy both originals. Backups are manual, with no scheduled copies or automatic pruning. Never publish a backup, key or recovered directory.

#### Recover without overwriting the original

To recover the latest complete stack snapshot, pick an unused instance name. For SSH or a named source, include the same target options used above. Allow space for a second copy.

```sh
python3 logios.py agent restore --into rescue
```

Look for `restored_stopped`. Logios verifies restored files, creates new volumes under `logios-rescue` and writes private settings to `~/.config/logios-rescue/` on the target. An existing name is refused. If interrupted, inspect the partial recovery and use a different name to retry. The original volumes and backup repository are left in place. The restored instance starts its own backup history on its first backup.

**Before starting the copy**, review addresses, ports, credentials and outgoing automations privately. The restored project retains the original ports and accounts. Stop the original before cutover to prevent duplicate mail, notifications, workflows and home automation. Run `python3 logios.py agent plan --instance rescue`, then `python3 logios.py agent apply --instance rescue` and `python3 logios.py agent status --instance rescue` with the same SSH target. Reconnect using `python3 logios.py connect --instance rescue`.

If the Docker host is lost, the standard Restic client can read an independent copy without Logios. On an isolated recovery host with the repository mounted at `/mnt/logios-backup`, run the following using a protected password file and an empty private destination. Check the snapshot ID before substituting it. The restored tree contains sensitive plaintext. Preserve numeric ownership when moving data back to Docker volumes.

```sh
export RESTIC_REPOSITORY=/mnt/logios-backup
export RESTIC_PASSWORD_FILE="$HOME/.config/logios/restic.key"
restic snapshots --tag stack
recovery=$(mktemp -d) && restic restore SNAPSHOT_ID --verify --target "$recovery"
```

Look in `stack/config/` and `stack/volumes/` under that directory. Older snapshots tagged `dashboard` still contain only `/source`. Use `restic snapshots --tag dashboard` and restore the chosen ID to another empty directory. Stack verification and recovery never select a dashboard-only or unfinished backup.

## Make it yours

- **Home** shows live checks for the services you connected. Select a row to fix that connection. Each strip shows up to 22 recent checks while the dashboard is active. Failed refreshes leave the last snapshot visible with its time and a retry button.
- **Quick note** keeps text in memory while switching dashboard tabs. Copy it or pin a short note to Home before reloading or leaving the dashboard. With Dictation connected you can record for up to two minutes or upload a file up to 15 MB. Recording starts only when you choose Record. Transcribe sends audio to the configured speech service. Cancel discards the recording. The text stays editable and is never sent to chat automatically.
- **Customize Home** previews the actual widget in light and dark. Use the eye to hide a widget without deleting it and the arrow to move it up. Your iPhone shares the layout.
- **Ask** lets you select an installed model, follow the answer while it arrives and stop an active reply. Leave the picker on your saved defaults or choose a model for both text and photos. Stop preserves text already received. A model server might continue its own processing after a stop request.
- **Mail → Handled** shows recent messages marked Done or Waiting. Reopen returns one to your inbox view. This list uses the same recent message window as your inbox.

To choose alternate local Docker ports before the first installation, open **System details**. Remote setup uses the server environment and SSH forwards.

## On a remote Linux server

In the unified Mac beta, choose **Add Linux server** to start with a spare computer, an existing Linux installation or a working SSH login. [The Mac guide](dictation/mac/Unified/Guide.md) covers USB setup, temporary pairing, hardware checks, optional agent tasks and revoking access. The new pairing flow has been tested with a simulated Linux console. It still needs a physical laptop test. The command-line path below assumes working SSH.

Your computer needs Python 3.9+ and the OpenSSH client. The server needs Python 3.9+, Docker with Compose and a user who can run Docker. Confirm that SSH works first. A configured SSH alias, a Tailscale hostname or a user and address all work. You can use regular SSH over Tailscale or [Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh) where permitted.

Open the launcher, select **SSH server**, enter the destination and run the copied command in Terminal. Or run this from the extracted folder, replacing the example destination.

```sh
python3 logios.py remote user@server
```

The command checks a list of server files against the release manifest, copies them over SSH to `~/.local/share/logios/releases/` on the server and opens the installer through a private tunnel. Choose services in the new browser tab. Leave Terminal open while connected. Control-C disconnects the tunnel. Docker services keep running on the server. Reconnect any time with `python3 logios.py connect --ssh user@server`.

The SSH wizard forwards setup on 18786, the dashboard on 8787 and the editor on 5679 by default. Keep these loopback ports free on both machines. For a separate installation use `--instance demo --setup-port 19886 --port 19887 --n8n-port 19679`. Include `--instance demo` when reconnecting. The SSH client handles authentication, including host key verification. Use an SSH config alias for custom ports or identities.

### Manual tunnel

Run `python3 logios.py` from the extracted directory over SSH. On your computer open a second terminal and use the tunnel command printed by the launcher. Replace `user@server` with your SSH destination. The defaults are shown below.

```sh
ssh -N -L 8786:127.0.0.1:8786 -L 8787:127.0.0.1:8787 -L 5679:127.0.0.1:5679 user@server
```

Keep the tunnel open and open the **private setup link** from the server terminal in your local browser. Choose **Dashboard and services**. The [dashboard](http://127.0.0.1:8787) and [workflow editor](http://localhost:5679) stay on loopback. Do not expose the setup port to your network. After the first install you only need the dashboard and editor forwards.

## Terminal controls

For Hermes with a subscription or external provider, choose **Hermes with a provider** or use `--services hermes`. The `ai` profile runs Hermes with Ollama. Pick one profile per stack. Each has a separate persistent Hermes volume. Switching between them stops the previous service and keeps its data.

For unattended installation use `python3 logios.py install --services ai,voice,automation`. For just the dashboard in Docker use `--services core`. Sign in with the key from `python3 logios.py key` in a private terminal. No accounts, credentials or personal workflows are copied.

| Command after `python3 logios.py` | Effect |
| --- | --- |
| `status` / `check` | List containers / probe configured services |
| `stop` / `start` | Stop or rebuild and resume the selected stack with existing volumes |
| `configure --services ai,voice` | Example selection. Stops unselected services and starts the chosen ones. |
| `update` | Rebuild after you update the checkout. Back up first. Existing Hermes profiles are preserved. |
| `model` | Retry the local model download if installation was interrupted |
| `key` / `rotate` | Show or replace the owner key. Rotation invalidates web sessions and native sign-ins. |
| `freescout --container NAME` | Preview the FreeScout import. See [Bring your FreeScout history](#bring-your-freescout-history). |
| `provision` | Load optional private SMTP and Apple files into the board volume |

If an install fails after writing configuration, fix the error, run `start`, then `model` if AI was selected. The default project is `logios`. To isolate a second install, set a unique `LOGIOS_CONFIG` directory and `LOGIOS_PROJECT` name and unused `LOGIOS_PORT` and `LOGIOS_N8N_PORT` for the first install. Continue to set `LOGIOS_CONFIG` for every command. Keep the configuration directory outside the checkout. Docker volumes and images live on the Docker host even when the checkout is on another disk.

## Bring your FreeScout history

Start Logios and open **Services → Import from FreeScout**. Enter the FreeScout **application** container name from `docker ps`. The page prepares commands to run from the Logios folder in a private terminal. The board never needs access to the Docker socket.

This importer targets FreeScout on MySQL or MariaDB with PHP, the bundled Dotenv loader and local attachments. The source container must have its application at `/www/html` or you can supply `--app-dir /path/to/app`. The importer uses the application's own database settings inside that container. Do not copy passwords or environment files.

1. Back up FreeScout and the Logios board volume. Replace `freescout-app-1` with the actual container. Check eligibility, byte counts and file availability without exporting messages. Only this first command works before installing Logios.

   ```sh
   python3 logios.py freescout --container freescout-app-1 --check-source
   ```

2. Preview the conversion in a temporary database. Leave room for both the mail and SQLite transaction files. For **Dashboard only**, add `--dashboard-only` to target the local dashboard installation. For a different Docker host, pass `--source-context NAME` with an existing trusted Docker context for the source. These options also apply to step 3.

   ```sh
   python3 logios.py freescout --container freescout-app-1
   ```

3. Check the totals. Resolve missing files first. The default import stops for unreadable files, file size mismatches and attachments over 32 MiB. Use `--allow-missing` only if you accept placeholders. To save the copy, run

   ```sh
   python3 logios.py freescout --container freescout-app-1 --apply
   ```

4. Refresh the dashboard and check **Mail → History**. Search by sender, subject, message text or ticket number. Compare a few threads, attachments, notes and counts with the source. Open, Waiting, Done and Spam map to active, pending, closed and spam. Changes to these states stay in Logios. Unsent drafts and items in review are displayed as unsent text. Nothing is sent or submitted to AI by the importer.
5. Connect each live inbox under **Services → Mail**. To save a reply to an imported thread, its mailbox must match exactly one connected account by email address. Verify the recipient. Sending still needs SMTP and approval from your trusted iPhone. New mail appears in Inbox, separate from the historical copy.

Repeat with the same source name to pick up additions and edits. For multiple installations, set a distinct stable `--source NAME` on every run. Source IDs must stay stable. A conflicting mailbox, customer or ticket number stops the import. Reimport preserves local status changes and keeps older copies when items disappear upstream. The transaction commits only after the exporter exits successfully and totals agree.

History lives in the private board data directory in `mail-history.sqlite`. It includes private mail and attachments in plaintext. Stop the board before a file-level backup and keep the entire volume together. The web reader shows plain text. The importer excludes deleted conversations, hidden messages, system events, non-email channels, assignments, automation rules, user accounts and credentials. It does not change delivery, stop polling, or retire the old server. Keep FreeScout available until you have tested your workflows and backups.

## Choose your AI

Open **Services → AI defaults** on the web to choose separate models for chat, widgets, photos and mail. Save to apply them across clients. Choose a vision-capable model for photos. Logios lists what the server advertises and does not verify each model’s capabilities. A manual selection in Ask overrides text chat. Photos use their own selection. If a selected model goes offline, Logios fails that request without retrying on another service.

- **Switch machines** — Use **Settings → Machines** to [open your Docker dashboard inside Logios](dictation/mac/Unified/Guide.md#switch-dashboards). Use **Setup planner** to choose a Mac or Linux destination per tool. Check the plan on each machine before approving installation. Disconnecting leaves Docker services running.
- **ChatGPT on Linux** — On a private server you control, choose **ChatGPT → Use ChatGPT on a server**. [Install the dashboard and connect directly](dictation/mac/Unified/Guide.md#use-chatgpt-on-linux). Sign-in tokens stay in server memory until disconnect or dashboard restart. Registration and account identifiers persist. Closing the Mac app leaves the server running.
- **ChatGPT with Hermes** — Choose [**ChatGPT → Use ChatGPT with Hermes**](dictation/mac/Unified/Guide.md#use-chatgpt-with-hermes-on-linux) or select **ChatGPT subscription via Nous Portal** under **Hermes with a provider**. [Enable plan sharing](https://portal.nousresearch.com/help/chatgpt-plan-sharing) first, then sign in to Hermes with that same Nous account. In Terminal use `--provider nous`. Verify model coverage in Nous before saving. Tools and unsupported models may cost extra.
- **Hermes on Linux** — Choose **Hermes → Install on server**. Pick a subscription, API, custom endpoint or local Ollama. [Review the install and test chat](dictation/mac/Unified/Guide.md#install-hermes-on-linux).
- **Server provider sign-in** — After installing the standalone Hermes profile, run `python3 logios.py hermes --ssh user@server --provider nous` privately to use Nous Portal. Omit `--ssh user@server` when already on the host. Include the same `--instance` if you selected one. Omit `--provider` to see the full [Hermes provider menu](https://hermesagent.com/docs/integrations/providers). Only use a server you trust to store credentials. Never paste device codes or login links into chat. Choose a model, approve a gateway restart, then select **Hermes · default** in the server dashboard and run **Test chat**. Provider terms, usage limits and costs apply.
- **New Mac provider** — Choose **Settings → Hermes**, **Ollama** or **OpenAI-compatible**, then **Set up on Mac** for guided installation. For an existing server choose **Connect existing**.
- **Existing Hermes gateway** — Leave Local AI unchecked during installation. In **Services → Hermes**, enter the gateway root URL (optionally ending in `/p/profile-name`) and API server key. Test and save, then choose the gateway default or one of its named routes. The gateway must support authenticated `GET /v1/models` and `POST /v1/chat/completions`. Your provider, login, plan and usage limits stay in Hermes. No subscription password or browser session belongs in Logios.
- **Bundled local models** — Enable Local AI to run Hermes and Ollama. The starter download includes Qwen3 4B Instruct for bundled Hermes and mail, plus Qwen3-VL 2B for photos. To choose another model, skip the starter downloads, then enter an Ollama library tag under **AI defaults → Download a local model**. Select the downloaded model directly and save. This does not reconfigure Hermes. The bundled gateway needs its starter model unless you configured it separately. The initial API tool selection is empty.
- **Other servers** — Connect an existing Ollama server by its root URL or use **OpenAI-compatible** for a server such as LM Studio, llama.cpp or a hosted API. Enter the API base URL (such as `http://localhost:1234/v1`) and a bearer key if required. The server must support `GET /models` and `POST /chat/completions` relative to that base. Use HTTPS for remote servers. In Docker, localhost is the board container. Use `host.docker.internal` for a service listening on a reachable host interface. Keep it private.
- **Optional ChatGPT plan** — On a local Rust dashboard bound to `127.0.0.1` without a public origin, choose **AI defaults → Connect ChatGPT plan → Continue with ChatGPT**. Sign in on OpenAI’s site and allow plan usage. Return to Logios and choose a model only for the tasks you want, then save. You can keep Hermes for chat and Ollama for email. The ChatGPT connector sends each selected request to OpenAI using your [plan allowance](https://developers.openai.com/siwc/token-sharing-open-source). It cannot transcribe audio. Disconnect in AI defaults to clear those assignments and local tokens. Logios retains a registration identifier for reconnecting. Local sign-in encrypts `chatgpt.json` with a separate key in the private profile. Exclude both from shared backups. Each installation signs in separately.
- **Privacy** — On the Rust dashboard, chat, widgets, mail and photos start off even when starter models are installed. If you relied on an inferred model before updating, choose it once in AI defaults. Select and save each destination explicitly. Previously saved choices remain in effect. An email summary or draft sends message text to that service. Providers may retain data or charge for use. Choose only a trusted Hermes profile with tools disabled for mail, since messages can contain malicious instructions. Changing the server URL or key clears saved choices for that connection. Choose Off to keep AI out of mail.

Direct model requests use one turn at a time. Hermes handles its own chat sessions. Replies can be resumed for ten minutes while the board stays up. The board does not automatically give the agent access to the host, your mailbox or coding sessions.

## What connects

- **Voice** runs CPU Whisper. The first use downloads a [pinned model](https://huggingface.co/Systran/faster-whisper-base/tree/ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66). A complete cache can load offline. The [GPU service](dictation/server/README.md) is a separate optional Linux deployment for CUDA and Tailscale, with Nano and 2B models. Its installation can restart an existing user service only with explicit replacement. Choose one endpoint per client.
- **Gmail** on the Rust dashboard uses [Google desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app) through your system browser. Open **Settings → Mail → Connect Gmail with Google** on the Mac or a private dashboard forwarded by the Mac app. Create a dedicated [Personal mode client](https://console.cloud.google.com/auth/overview/personal) for **Desktop app**, download its JSON and [enable Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in the same project. Choose that file in Logios, continue and sign in with the creator account. Keep the dashboard and tunnel open. [Personal mode](https://support.google.com/cloud/answer/15549945) is single-user. A shared client for distribution would need separate review under Google’s verification rules. Workspace administrators can restrict access.
- **Google permissions** default to reading mail unless you select outgoing mail. The optional [gmail.modify permission](https://developers.google.com/workspace/gmail/api/auth/scopes) lets Logios send or move mail to Trash with your approval. Logios never requests permanent deletion. The selected dashboard encrypts the refresh token and client configuration with a key in its private profile. Protect the whole profile and its backups. **Edit** reconnects the inbox. **Disconnect** removes the local connection and requests revocation. Check [Google connections](https://myaccount.google.com/connections) if revocation fails. Saved drafts and local sent copies remain. Only allow mail access in chat with a provider that respects [Google’s Limited Use requirements](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including no training of general models on your mail.
- **Multiple inboxes** under **Settings → Mail → Add multiple inboxes** accepts a plain list, a CSV column or text from an AI. Use one provider per batch. For Hostinger Mail, paste the addresses, review the server and enter [an app password per mailbox](https://www.hostinger.com/support/how-to-create-an-app-password-for-hostinger-email/). Leave aliases out. Retry just the remaining accounts. Fastmail and custom IMAP are supported in batches. iCloud and eligible Gmail app passwords remain available individually.
- **Mail** supports 20 inboxes total. IMAP uses TLS on port 993. Mail opens the newest 32 messages per inbox and previews the first 256 KiB per IMAP message. Choose **Load full message and attachments** to fetch larger messages up to 36 MiB including email encoding. Use **Load older mail** across accounts or within one account. Choose **All mail**, **Archive** or **Sent** for provider history. Typing filters loaded mail. Press Enter to search the provider. All mail can include Spam, Trash and duplicate IMAP folder copies. Labels, Done and drafts stay in Logios. Choose **Reply all** for a group reply or **Compose** for new mail. Separate addresses with commas. To, Cc and Bcc support up to 50 distinct recipients in total. Add up to 20 files totaling 18 MiB by dropping, pasting or choosing files. Your mail provider may have lower limits. Files saved in drafts and local Sent copies stay in the dashboard’s private storage. Chat receives no attachment data. The reader shows supported text formatting and blocks remote images and scripts. Download attachments only from senders you trust. Imported FreeScout history remains separate.
- **Chat access** is available from the shield in Ask and in Settings. New permissions start at **Ask first**. Review any grants you saved before updating. Set **Allow**, **Ask first** or **Block** for each capability, inbox and machine role. A one-time approval covers the displayed request. Changing access invalidates pending requests and stops affected inbox rules. This controls AI access. You can still open Mail and Machines yourself. Try “Check my connected services”, “Show my open tasks”, “Pin a note on Home” or “Review my setup”. Task previews and Code activity are read-only. Setup opens a plan for review. Chat can also show or hide service cards, change service alerts and replace briefing times. No shell is exposed.
- **Ask about mail** in regular chat. Choose the same model for chat and mail, or approve access from chat if mail is off. Google consent is also required per inbox. Ask “Find email from Alex” or “Review all matches for invoices in the archive”. Search reads permitted folders on demand. A page shares up to 48 excerpts across accounts, at most 32 per account. Explicit requests for all matches can combine four pages per turn. Check the coverage and gaps, then choose **Continue search** for more. A summary can miss details. Expand the results to read a message in sections, follow a thread or draft a reply. IMAP threads depend on message headers and Gmail uses its conversation ID. The reader reports oversized or incomplete messages. Attachments and credentials stay out of chat. Only you can send or delete.
- **Mark done in Ask** uses the **Organize mail** permission. Try “Mark all the GitHub emails about Codex as done”. Review the matches and choose **Mark done**. Check any gaps and continue for older results. For an existing result list, try “Mark message #2 done” or “Mark these done” for the current page. **Undo** reopens the messages changed by that action. Done is local to Logios and leaves read flags, folders and drafts alone.
- **Machines** shows the dashboard host. In the Mac app, open **Settings → Machines & Stats** and turn on **Share Mac stats** for that server. The app sends CPU, memory, disk, load, cores and uptime through the existing connection. Sharing resumes on reconnect, including after relaunch. Turn it off there to revoke the feed. A lost connection marks the reading stale after 45 seconds and expires it after five minutes. Chat asks separately before reading each machine by default.
- **Inbox automation** can label messages Needs you or FYI and save new reply drafts. Choose a model, then run once or turn on new mail separately per inbox. The dashboard checks roughly every 90 seconds while running. Each pass processes up to eight items and skips existing drafts. Automatic checks start with new arrivals and resume a backlog on subsequent passes. Use Ask to review older history. Subjects and up to 2,400 body characters per message go to the selected provider. Model usage may cost money. Independent tools or credentials given to a gateway are outside Logios controls. Keep them disconnected.
- **Sending** requires your choice on the Google consent screen or **Set up outgoing mail** for IMAP. For IMAP, saving tests SMTP over TLS on port 465. The iCloud preset is incoming only. In the Mac app, review and approve the recipients, subject, message, link destinations and attachment list in the native window. Moving an incoming message to provider Trash (IMAP accounts require MOVE) and discarding a draft also require your approval. The browser alone cannot approve these actions. Logios keeps the latest 100 sent copies locally and does not upload them to Sent. Providers may save their own copies.
- **iPhone** supports new mail and replies to one recipient in plain text. Tap the pencil in Mail, check the sending inbox, then save a draft or review and confirm Send. You have five seconds to undo. Use the Mac for formatted mail, additional recipients and attachments. In Drafts, compare the shown phone ID and run `python3 logios.py trust --phone PHONE_ID` on the server. Use `revoke` to remove trust. A legacy `smtp.json` in the private configuration directory with string fields `host`, `user`, `password` and `from` can be installed with `provision`. For new drafts this applies only when its sender matches the inbox.
- **Machines** shows the runtime's CPU, memory, disk and service health. Inside Docker these are container-visible metrics. To include Tailscale peers, opt in with the host reporter below.
- **Daily briefings** run up to eight times per day in your selected time zone. They summarize unread subjects, waiting threads and unavailable services in Home and chat. The latest 30 remain on the server. Times missed while the board is off are skipped. Clear the schedule to disable it.
- **Home widgets** can be edited in Services. Plain text, headings, lists and simple color attributes render to inert images in three sizes. Long content is clipped to fit. You can also ask for a widget from iOS. Scripts, remote assets and arbitrary CSS are unsupported.
- **Automations** run in n8n. Use the editor to create workflows. Add your n8n API key in Services to see active workflow counts and receive alerts for newly detected failed executions on a configured phone.

### Connect your tools

With a model connected, open **Ask → Set up Logios with AI** on the dashboard where you want the connections. Type a request such as “Connect my iCloud inbox and GitHub”, then choose **Create setup plan**. You can also start from **Settings → Set up with AI** or type `/setup` followed by a goal in chat. Open each step to review the suggested settings, enter credentials privately and save. The assistant can fill unused chat and mail defaults with your approval. Existing routes stay in place. Use the Mac setup planner to review Docker installations.

Open **Settings → Your services**, then search or choose a category. Select a service and follow its instructions, or use **Copy agent instructions**. These optional connections read an existing account or server and add cards to the web dashboard, including the Home Screen web app. For a new local service, use [Optional apps](#install-optional-apps) first.

#### Start with [Enkrio](https://enkrio.com/)

1. In Enkrio, open **Settings → AI connections → Other**. Name the connection **Logios** and allow only task reading (`tasks:read`).
2. In Logios select **Enkrio**, paste the connector key privately and choose **Test and save**. No separate MCP process is required.
3. Open Home for your synced tasks, due times when available and checklist progress. Logios calls only `list_tasks`. It sorts the first 100 open tasks by due time, shows up to five and marks an incomplete count with **+**. Offline changes appear after Enkrio syncs.

To turn it off, disconnect in Logios and revoke the key in Enkrio. You can also keep Vikunja alongside Enkrio.

| Service | What appears on Home | Setup |
| --- | --- | --- |
| [Gitea](https://docs.gitea.com/api/operations/repo-list-pull-requests/) | Up to five recently updated open pull requests, with links to your Git server | Use the installation URL and `owner/repository`. For private access add a token with repository read permission. |
| [GitHub](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests) | Up to five recently updated open pull requests, with draft status and links | Enter `owner/repository`. Use a fine-grained token limited to that repository with read access to pull requests for private access. |
| [Uptime Kuma](https://github.com/louislam/uptime-kuma) | Monitor state and 24-hour uptime, with problems first | Paste a status page ending in `/status/home` or your own slug. Logios reads the monitors published there, without an admin login. Use a page reachable from the board. |
| [Restic](https://restic.readthedocs.io/en/stable/075_scripting.html) | Latest snapshot time and an overdue warning | Set a maximum age in hours. Follow the reporting steps below. |
| [Proxmox VE](https://pve.proxmox.com/pve-docs/pve-admin-guide.html) | Online nodes, running virtual machines and containers | Enter the HTTPS root including the port, the API token ID (`user@realm!name`) and its secret. Give the user and token only audit access to the resources you want visible. The board needs to trust the server certificate. |
| [Home Assistant](https://developers.home-assistant.io/docs/api/rest/) | Current readings for up to six entities, including units and unavailable states | Enter the server root, a token from a dedicated user and entity IDs such as `sensor.office_temperature, light.hall`. |
| [Vikunja](https://vikunja.io/docs/filters/) | Up to five unfinished tasks with due dates, earliest first | Enter the server root and an API token with **Tasks → Read all**. |

#### Add another service or switch providers

Choose **+ Custom**, enter a name and a full address, then choose the connection type. You can add up to 24 custom services.

- **Shortcut only** opens the site from Home. It makes no background requests and does not count towards service health.
- **HTTP health check** expects a successful HTTP response to a GET. Use a dedicated health endpoint if available.
- **JSON values** reads an endpoint on the same origin. Choose **Find fields**, pick up to six fields, then edit their labels. The picker returns paths without example values. You can also type a mapping such as `Running = stats.running` or `Queue = jobs.0.name`. Only choose values you want visible on Home. Logios supports strings, numbers and booleans. Use a read-only adapter for APIs that require custom code, different request methods or sign-in flows.

To reuse a layout, choose **Share plugin template** on a saved custom service. Review its name and field paths before sharing the JSON. Choose **+ Custom → Import plugin template** and **Load template** to edit a copy. Enter the addresses and credentials yourself, then test and save. No request runs on import. The template format accepts data only.

A JSON card template looks like this.

~~~json
{
  "format": "logios-plugin-v1",
  "name": "Media library",
  "mode": "json",
  "auth": "none",
  "fields": "Running = stats.running\nQueue = stats.queue"
}
~~~

For **link** mode, include only format, name and mode. For **health**, also include auth. Supported authentication methods are **none**, **bearer**, **api-key** and **token**.

Check URLs can use a bearer token, `X-API-Key` or token authentication. Use a trusted HTTPS endpoint without redirects, query strings, embedded credentials or fragments. HTTP is allowed for loopback only. Inside Docker, loopback refers to the board container. The service and check URLs must have the same scheme, host and port.

To change providers, open a connected service, choose **Provider** and select an unused service or **Custom service**. Logios keeps the old connection until the new settings pass validation and you save. For example, switch Gitea to GitHub or to a custom Git server. This changes the card and discards the old local connection. It does not migrate data or revoke the old token at the provider. To keep both, add them separately. Use **Home widgets → Service cards** to hide a card while keeping checks active.

#### Report Restic backups

Save **Restic** with the maximum acceptable age (36 hours by default). Import a JSON file from `restic snapshots --latest 1 --json` in the form for a one-time reading. For ongoing updates, run the following in the extracted Logios folder on the backup host after a successful backup. Use the same repository environment as your backup job.

```sh
restic snapshots --latest 1 --json | python3 logios.py agent services report restic --ssh user@server
```

Omit `--ssh user@server` when Docker runs on the backup host. For a named instance include `--instance NAME`. Use `--preview` instead for a local dashboard-only session. The reporting process needs administrative access to the chosen Logios installation. Only use this on a trusted host. The browser or CLI extracts the newest timestamp before contacting the board. Files, paths and repository passwords stay on the backup host when using the command. This reporting command only records a timestamp. A recent snapshot from one job can mask an older one, so filter the Restic command to the job you want to track.

#### Privacy and refresh

Enter tokens only in the credential field. Editing a connection requires re-entering any token you wish to use. The dashboard encrypts saved IMAP and SMTP passwords using AES-256-GCM. It converts existing mailbox passwords on startup and encrypts newly provisioned SMTP passwords. Keep the owner-only `mail-key.json` with the profile when restoring or moving it. If the key is missing, restore the matching key from backup before restarting. The separate `gmail-key.json` protects Google grants.

The dashboard uses `profile-key.json` for saved connector secrets, push registrations and local ChatGPT sign-in. Keep it with the other keys. Anyone with the full profile can recover the credentials. Original provisioning files, older backups, messages and attachments can contain plaintext. Back up the entire profile privately with encryption before upgrading. Restore the matching profile and keys together if you roll back.

The board reuses Enkrio and GitHub results for two minutes and other connection results for 20 seconds. Refresh on Home or in Services to check immediately. Daily briefings include counts and service health. The dashboard excludes task descriptions, pull request bodies and unrelated device attributes.

## Optional host reports

The Mac dashboard can read local T3 activity when you check the opt-in box. You can also set `LOGIOS_T3_DIR` to a trusted T3 root. The read-only integration uses T3's internal SQLite tables and caches. It exports thread titles, project names, links, models, activity, token aggregates and available plan limits. It does not need provider credentials. T3 format changes can leave sections empty. Subscription details can also be added manually.

For Docker, run `logios report --watch` with the Rust executable on the T3 host. Add `--tailscale` to include visible device names, network addresses and status. This writes a private snapshot every minute to `~/.config/logios/reports/threads.json`. Keep the process running. For separate hosts, securely mirror only this file to a dedicated directory on the Docker host.

Set `LOGIOS_REPORT_DIR` in the Docker host's private stack.env to that directory's absolute path and run `python3 logios.py start`. The board runs as UID 1000 and needs directory traversal and file read permission. Never mount your entire T3 home. Reports older than five minutes are marked stale.

## Phones and push

Use a private reverse proxy with a trusted TLS certificate and the original Host header. Forward to 127.0.0.1:8787, allow long chat requests and disable response buffering for SSE. Set `LOGIOS_ORIGIN=https://your-private-host` without a trailing slash in the private stack.env and run `start`. Sign in over HTTPS after this change. Only give the key to your own devices.

**Web notifications** work without an Apple developer account. On iOS or iPadOS 16.4 or newer, open the private HTTPS address in Safari and choose **Share → Add to Home Screen**. Launch Logios from that icon and sign in there. On a desktop or Android, use a browser with Web Push. In **Services → Web notifications**, choose **Enable on this device**, allow notifications and select **Send web test**. Each browser needs its own permission. Signing out or turning off alerts removes that browser. Rotating the owner key resets all web registrations.

The board generates a private Web Push signing key in its data volume. It sends encrypted, generic new mail, briefing and failed workflow alerts directly to your browser vendor’s push service. The provider can see delivery metadata. No Logios relay or inbound public port is needed. The server needs outbound HTTPS, and your phone needs access to the private server to open an alert. Optionally set `LOGIOS_PUSH_CONTACT` in stack.env to a public HTTPS contact URL or a `mailto:` address for the provider. The default is the project URL.

**Service alerts** are off by default. In Services, turn on **Service alerts** after connecting a browser or iPhone. The server checks connected services every two minutes while a push destination is registered. Two consecutive failures trigger one outage alert, followed by one recovery alert when the service responds. A late or missing Restic report also counts as a failed check. An individual Kuma monitor, Proxmox node, sensor or inbox can show as partial while its service remains reachable. Service names can appear on the lock screen. The server cannot alert you about its own shutdown. Restarting it resets the failure counters.

**Native iPhone notifications** use [your own signed iOS build and APNs credentials](apps/ios/README.md). Open Mail in the app, allow notifications and use **Services → iPhone app → Send iPhone test**. Choose one alert channel per device to avoid duplicates. Native widgets and Live Activities use the iPhone app.

Other clients
- [Mac dictation](dictation/mac/README.md) and [Flutter recorder](dictation/mobile/README.md)
- For the Compose voice endpoint, run `python3 deploy/pair.py https://your-private-host` on the server. Transfer the resulting private `voice/logios.pair.json` to the phone. For Mac run `dictation/mac/Scripts/pair YOUR_SSH_HOST --compose` using the default server configuration path. Pair again after TLS leaf renewal. A paired recorder stops if a different dashboard speech provider replaces the stack’s Whisper service. Compose maps all client model and cleanup choices to Whisper base. Each recording must contain 0.1 to 300 seconds of audio. The service decodes it in memory, skips silent clips and uses cached weights when available. For the standalone GPU server follow its own pairing instructions.

## Privacy and maintenance

The owner key grants full dashboard access. Keep the entire private board volume secret, including keys, drafts and local mail history. Protect the host account, Docker access, local browser profile, devices and backups. The default configuration directory is `~/.config/logios`. It holds stack.env with separately generated service keys. Never post that file, pairing data, raw runtime logs, Docker inspect output or expanded Compose configuration. Use `check` for diagnostics. A private endpoint is still required even with an access key.

The board does not mount Docker's socket. Configured services receive the data sent to them. Hermes and n8n maintain their own histories. Use [stack backups](#stack-backups-and-restore) to save the private configuration and managed volumes together. Keep your backups encrypted. No installer step removes a volume.

## Development

### Build a dashboard ZIP

Use a current stable Rust toolchain, Node 24+ with npm and Python 3.9+ on the build machine. Run the following in a clean checkout on the target platform. Choose a new output path for each build. The packager builds the web app, embeds it with the Rust server, includes license notices and writes an adjacent SHA-256 checksum.

```sh
npm ci
python3 scripts/rust_beta.py /tmp/Logios-preview.zip
```

For cross-compilation, pass `--target` with a supported Rust target and configure the corresponding C toolchain for SQLite and TLS. See [the migration notes](RUST-MIGRATION.md) for the verification steps.

On a matching computer with Chrome, test an archive with `node tests/mac-beta.mjs /tmp/Logios-preview.zip`, substituting the ZIP path. The test uses a fresh profile and a temporary loopback port. For standalone launches it restricts the child process's PATH to shell utilities. To check Linux terminal sign-in, run `sh start.sh` in a private terminal, open the link, pin a note and restart offline. Confirm that the note remains and that a second launch provides a fresh link.

### Source checks

Build the normal web app and Rust server following [the migration notes](RUST-MIGRATION.md). Set `LOGIOS_RUST_BINARY` to the absolute path of the optimized executable when running `npm test` so the native contract tests run. Check installer behavior with `python3 -m unittest discover -s tests`. The HTTP tests use an isolated temporary state directory and a mock upstream. Run `node tests/connections-ui.mjs` after building to exercise the service cards against isolated providers at four viewport widths. Run `node tests/setup.mjs` to exercise the Mac launch flow with Chrome, widget preview and layout, offline recovery, photo upload, streaming and cancellation. The integration tests use simulated mail and push services. With a disposable Compose install and Playwright's matching Chromium available, `node tests/setup.mjs --docker` tests the setup handoff and `node tests/ui.mjs` checks onboarding, dashboard tabs, phone layout and sign-out. It writes screenshots to ignored build output. Set `LOGIOS_CONFIG` and `LOGIOS_PROJECT` for the isolated Docker tests. To test browser recording with synthetic audio, set `LOGIOS_AUDIO_FIXTURE` to an absolute path to a 48 kHz PCM WAV file with a little trailing silence and set `LOGIOS_AUDIO_EXPECTED` to the words spoken during the first three seconds before running `node tests/ui.mjs`. Never run it against a personal inbox. See the client READMEs for platform checks.

## License and credits

The original Logios platform code is licensed under the [Apache License 2.0](LICENSE). You can use, modify and sell it. When redistributing it, include the license, retain applicable credits from [NOTICE](NOTICE) and mark modified files. See section 4 of the license for the full conditions.

The dictation projects keep their MIT licenses for [Mac](dictation/mac/LICENSE), [mobile](dictation/mobile/LICENSE) and [server](dictation/server/LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the provider icons and Flutter templates. Read the [distribution review](LICENSES.md) before sharing builds.

Dependencies, container images, models and trademarks have their own terms. Check those terms before redistributing a stack or offering a hosted service, especially for optional [n8n automations](https://support.n8n.io/article/can-i-use-your-license-for-my-use-case).

## Signing and distribution

The installer ZIP contains source and launcher scripts. It does not contain a signed Mac application. For an outside-the-store Mac release, package the finished app, sign it with a Developer ID Application identity, enable hardened runtime and secure timestamps, then [notarize it with Apple](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution). Staple the ticket to the app or disk image and verify it on a clean Mac before sharing it. For the combined app, set `LOGIOS_DISTRIBUTION_SIGN=1` and `SIGN_IDENTITY` to your Developer ID Application certificate fingerprint when running both `build-unified` and `build-dmg`. This signs the helpers, app and disk image with secure timestamps. Notarization is a separate step. Recompute the published checksum after stapling.

An Apple [Team ID](https://developer.apple.com/help/glossary/team-id/) identifies the developer account. Keep signing private keys, exported identities, provisioning profiles, APNs keys and notarization credentials out of Git and public release files. Review signed artifacts for embedded device identifiers and private configuration.

For iPhone, follow the [source build instructions](apps/ios/README.md) with your own team. [Ad hoc builds](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/) require registered devices. [TestFlight](https://developer.apple.com/testflight/) supports external beta testers. For push, the current server needs credentials for the team and bundle that signed the client. Never distribute a shared APNs signing key to self-hosted servers.

</details>
