# Logios for Mac

Logios runs on Apple silicon with macOS 27 or later. See the [release notes](https://github.com/ADAM-DAG/logios/releases) for the signing and notarization status of your download. When moving from an ad hoc build, macOS may ask for permissions once more. Windows and WSL2 are untested.

## Install and open Logios

1. Quit older copies of Logios, Logios Dictation and Typo Bouncer. They can compete for the same profile or keyboard shortcuts.
2. Keep the prior app for rollback when updating. Open the disk image, drag **Logios.app** to **Applications** and eject the disk image. If you built a ZIP, extract it first.
3. Open **Applications → Logios**. To keep it handy, Control-click the Dock icon and choose **Options → Keep in Dock**. Next time, open Logios from the Dock or Spotlight. No command is needed. If Spotlight finds multiple copies, check the location in Finder and use the one in Applications.

Choose **Settings** or press **⌘,**. **This Mac** contains your shortcuts, microphone, permissions and startup options. **Dashboard** controls services, AI defaults, chat access and preferences for the machine in the top left. In a narrow window, use the menu above the settings. Choose **Done** to return to the dashboard.

**⌘W** closes the window and leaves shortcuts active. Click Logios in the Dock, choose **Open Dashboard** from its menu bar icon or press **⌘0** in Logios to bring it back. **⌘Q** quits the app.

## Start here

Choose **This Mac**, **Linux server** or **Open existing dashboard**. You can also choose a saved server, open **Setup tour**, or choose **Skip setup**. To return, choose **Set Up Logios…** from the menu bar. **Restart planner** clears the current selections and keeps saved connections.

Under **Manual setup**, choose **Set up** on an individual service or select several tools and choose **Review setup**. For Docker services, choose **Install** and verify the machine on each row. Review the installation on each machine separately. Keep passwords, API keys and private links out of chat.

### Set up with AI

1. Choose **Set up with AI** on Home or use the wand in Ask. You can also enter `/setup Set up Gmail` in Ask. Use the dashboard that should store the new connection.
2. Connect **ChatGPT** in your browser or choose **Other providers** for Hermes, Ollama or another endpoint. If you need a new installation, use **Install** on This Mac. Use a trusted profile with tools disabled.
3. Pick a setup model, describe your goal and choose **Suggest tools**. Check the selections. Turn on **Mail summaries and drafts** only if you want to share excerpts with the provider.
4. Choose **Review setup** to use your own choices. On This Mac, **Ask model to review setup** can recommend a connection or installation where you selected **Choose later**.
5. Check every destination. **Fill empty AI defaults** preserves previous selections. Approve Docker changes separately and finish sign-ins privately. **Open in Logios** opens the installed dashboard, which has its own accounts and AI defaults.

Suggestions send your goal and a feature list. Planning sends tool IDs, setup choices and any instructions you type. Keep addresses, passwords, keys and personal information out of those fields. Provider fees or plan limits may apply. The model can recommend installing a service or connecting an existing one. Logios rejects unexpected actions and never runs model-generated commands. The installer uses your chosen machine. To replace a saved model, use **Settings → AI defaults**.

## Add a Linux computer

Choose **Linux server** at startup or **Add Linux server** in the planner. Use **Spare computer** for Ubuntu installation instructions, **Pair locally** for an existing Linux installation on your home network, or **SSH** for a configured login.

### Over Tailscale

Choose **Tailscale** and [connect both machines to the same tailnet](https://tailscale.com/docs/how-to/quickstart). Keep public access off. Paste a verified SSH alias such as `workshop` or `sam@workshop`. Choose **Check connection and hardware** and confirm the machine. Select **Use this server** for new installations or **Connect to existing dashboard** to open an existing one.

### If the check stops

- **First connection** — Compare the OpenSSH key type and fingerprint in person before accepting the server on your Mac. [Tailscale SSH](https://tailscale.com/docs/features/tailscale-ssh) uses a separate identity. Confirm that identity independently. Stop on any unexpected change.
- **Login rejected** — Use the saved SSH name that works in Terminal. Complete any private Tailscale sign-in there. Logios needs noninteractive access. A password-only login needs a key, local pairing or authorized Tailscale SSH.
- **Python** — The Linux account needs `python3` version 3.9 or later in its SSH environment. The command in Logios checks this without installing anything.

Use **Try again** after a fix. **Plan without checking** lets you review choices when the server is offline. Verify access before installing.

### USB and local pairing

Back up the laptop and USB stick first. Flashing erases the selected stick. Ubuntu can erase the selected laptop disk. Check the device name and capacity before each write. Use a separate writable drive for the pairing helper if the installer stick is read-only.

For an existing SSH login, verify the host fingerprint on Linux before accepting it in Terminal. The hardware check needs key access without interactive prompts and Python 3.9+. If you need a key, choose **Pair locally**. A failed check is not permission to install elsewhere.

On a trusted home network, save logios-pair.py from the Mac app to a writable USB drive. If offered several addresses, choose the Mac address on the laptop’s network. On Linux, run `python3 -I logios-pair.py` from its folder as your regular user. Verify the Mac key ID and enter the six digits on the Mac within five minutes. The helper expires after 30 minutes. Use a new file if you change networks or restart pairing. Allow local network access if prompted. Pairing uses private IPv4, UDP 43726 to the Mac and SSH on port 22 to Linux. No router port forwarding is required.

The Mac saves a dedicated key and the server identity in its private Logios profile. The SSH login persists after setup. To revoke it on Linux, remove only the matching line ending in Logios-<Mac key ID> from ~/.ssh/authorized_keys. Revoke older keys after re-pairing. If the address changes, pair again or use a separately configured SSH alias. Hardware checks are read-only estimates. Check actual disk space and laptop sleep behavior before relying on a server.

To reconnect after quitting, choose **SSH**, enter the exact paired user@address and check again. A new helper replaces a pending one. If the code expires, rerun the helper before its 30 minutes are up. If the host key changes, stop and check the laptop in person.

## Switch dashboards

Choose **Open existing dashboard** at startup or **Settings → Machines & Stats** at any time. For a server, enter a verified SSH alias or user@host and choose **Connect…**. For a local Docker stack choose **Docker on This Mac…**. Check the target in the Mac confirmation. The default installation must already be running. For a dashboard configured for private HTTPS, sign in at its own address.

- The machine menu at the top switches between **This Mac** and the connected dashboard. Notes, inboxes, providers and settings stay on the selected machine. Add accounts there. You can use a server without configuring a second dashboard.
- **Remember this address** saves the SSH name on this Mac after a successful connection. The list excludes passwords, keys and sign-in links. To forget an address, disconnect and choose **Forget** next to it in **Machines & Stats**. This clears its startup, stats and dictation permissions.
- In **Settings → Machines & Stats → Open at launch**, pick a saved address to reconnect over a private SSH tunnel. Choose **This Mac** to stop reconnecting. In the setup guide you can also select **Open this dashboard on launch** when connecting.
- If a connection fails, check SSH and the running dashboard, then click **Retry**. You can continue using this Mac while the server is offline. **Disconnect** closes the extra dashboard and its tunnel. Docker services keep running. Quit Logios to end both sessions.

## Pair your iPhone

On a connected server with private iPhone access enabled, choose **Settings → Machines & Stats → Pair iPhone**. Connect your iPhone to the same Tailscale network, open Logios and tap **Scan QR Code**. Keep the code private. It works once for two minutes. Choose **New Code** to replace it.

Mail and Hermes connect to the server even when your Mac is off. Scanning a new code replaces the previous iPhone. **Revoke Access** disconnects the phone and cancels any unused code. Already downloaded data remains on the phone.

## Use ChatGPT on Linux

1. Choose **Install → ChatGPT on Linux** and enter the verified SSH alias. Use only a private server you control. Check the machine, review the plan and choose **Approve and install**. This option needs neither Hermes nor Ollama. On an older dashboard, review any proposed update before approving it.
2. Choose **Open AI defaults → Continue with ChatGPT**. Review the Logios request in your browser. Come back, select the tasks that may use your plan and save. Requests for those tasks go to OpenAI and count against your plan.
3. Use **Disconnect** in AI defaults to end plan access. Closing the Mac window leaves the server running. The server holds sign-in tokens in memory until you disconnect or restart the dashboard. It saves registration and account identifiers for reconnection. After a restart, sign in and choose your tasks again.

## Use ChatGPT with Hermes on Linux

1. Choose **Install → Hermes with a provider** and select **nous** after installation. Check the server and install Hermes. No local models are required.
2. Choose **Link ChatGPT in Nous Portal**. Under **Linked accounts**, choose **ChatGPT**, approve plan sharing and check that the switch is on. A free Nous account is enough. Requests go through Nous and [only eligible requests count toward your plan](https://portal.nousresearch.com/help/chatgpt-plan-sharing). Other models and tools may incur charges.
3. Return to Logios, verify sharing and choose **Sign in**. Authorize Hermes with the same Nous account using the private device code. Pick a GPT model you’ve verified is covered and choose **Save model and restart Hermes**. Logios can’t verify billing.
4. Open the dashboard and choose **Hermes · default** in **AI defaults**. Save and run **Test chat**. A successful response checks connectivity. Check actual usage in ChatGPT settings.

## Install Hermes on Linux

1. In setup choose **Install → Hermes with a provider**. Check the SSH address. The Mac and Linux computer need Python 3.9+. The target needs Docker 28+ with Compose.
2. For local models choose **Ollama and Hermes** and review the optional Qwen download. For an existing model provider, use **Hermes** by itself. Provider terms and costs apply.
3. Choose **Check install plan**. Verify the host, [licenses](../../../LICENSES.md) and downloads before approving. A new install creates a private Linux dashboard on port 8787. Existing installations stay unchanged. After an interruption, choose **Check status** in the same panel to see which services started. **Start saved services** retries the same configuration. If Docker runs out of automatic network ranges on Linux, Logios looks for two unused private subnets for this project.
4. For Nous, Grok or MiniMax, choose **Sign in**, approve the server, copy the code from Logios and open the provider in your browser. Approve access and return to Logios. Choose a model and select **Save model and restart Hermes**. For other providers, follow the private prompts in Terminal. The server stores its own credentials. Keep codes, login links and keys private.
5. Choose **Open in Logios**. In the server dashboard, open **AI defaults**, choose **Hermes · default**, save and run **Test chat**. This sends a test to your provider. A running gateway alone does not confirm model access. The Mac app keeps its own settings.

To change providers, repeat the server check for that standalone installation and choose **Choose another provider**. For an older Ollama installation, use the Docker setup wizard to switch to **Hermes with a provider**. This starts a separate Hermes profile and preserves local model data. Keep internal service ports private.

## Change the Hermes model

In **Ask**, click the model name below the message field. The same menu opens **AI defaults**. Choose an available model for your next chat messages. The change takes effect without restarting Hermes. Choose **Default** to return to the dashboard’s chat route. Photos, mail processing and widgets keep their own routes. Connected mail and dashboard actions require the approved default chat route.

To keep a choice across Mac restarts, select it under **Settings → AI defaults** and save. For questions about your inbox, select the same model for chat and mail and review its permissions.

To change the underlying gateway default on a provider-backed Hermes server connected by SSH, open **Settings → Hermes model** on your Mac. Search the provider catalog, select a model, choose **Use model…** and confirm. This changes every task routed to that Hermes instance and restarts only Hermes. Catalog entries may require provider access or incur usage charges. **AI defaults** controls which tasks use Hermes.

## Install a new stack only if needed

Already running Logios on Linux? Open that dashboard in the Mac app and go to **Settings → Dictation → Set up dictation…**. Choose **Install on this server** and confirm the server name. Logios downloads CPU Whisper and its model before restarting the dashboard. Other services keep running. If the service says **Offline**, choose **Start dictation**. Once it’s running, choose **Test dictation & edit shortcut**.

Skip this section when reusing an existing service. Docker services have their own dashboard. Bundled Ollama, Hermes and speech are private to the stack. The Mac shortcut can reach bundled Whisper over the existing private connection. Keep internal ports private.

Choose **Review Docker installation** or select a machine under **Review setup**. Check Docker 28+, Compose, Python 3.9+, free disk space and the [licenses](../../../LICENSES.md). Choose **Check install plan**, review the tools and optional downloads, and approve **Approve and install** only on the intended machine. New installs use `--new-only`. A detected installation is left alone. Choose **Open in Logios** and claim new app accounts privately.

### Optional Terminal route

1. Under **Manual setup**, choose **Extract setup files** and pick a private location. Logios creates a new **Logios Setup** folder and selects it in Finder. In Terminal type `cd` followed by a space, drag that folder in and press Return. Keep it for reconnecting.
2. Check Python 3.9+ on the Mac and target, Docker with Compose on each install target and the terms in LICENSES.md. For the full starter stack allow about 20 GB free on the Docker disk and 12 GB available RAM. Optional apps need more. Check laptop sleep settings.
3. Work through one target at a time. Run the displayed commands individually on the Mac. The CLI word `agent` selects JSON output and needs no AI. First run **plan**. Check the host, existing installation flag, services, ports, downloads and issues. If a stack exists, stop and use its saved configuration or connect to its services. For a conflict, change the plan before proceeding. Never change targets to work around an SSH error.
4. Only after a successful plan and your approval, run **apply** with the same flags. Check **status** for `running` and `up`. For a partial install, check status and the reported issue first. Repeat the same plan and verify the saved selection before retrying. Keep existing volumes and credentials.
5. Run **connect** privately. Keep Terminal open for SSH. Claim each new app account and test one feature at a time in that dashboard. Repeat **connect** to reopen it later.

## Navigate the dashboard

Press **⌘1** for Home, **⌘2** for Mail, **⌘3** for Code and **⌘4** for Machines. **⌘K** finds actions. **⌘J** opens Ask next to your work in a wide window. **⌘R** refreshes the active dashboard.

In **Ask**, use **+** to attach photos and the microphone to dictate when speech is connected. Return sends or queues a message. Shift-Return adds a line. Click the square to stop a response. The tabs follow the Mac’s Reduce Motion setting.

**Edit Home** lets you hide, restore and reorder cards separately on each computer. Drag the handles or use the up and down buttons. Use **New widget** to create a widget. Click a pinned widget to edit or resize it. Removing it from Home keeps it in the gallery. Deleting it also removes the saved widget from the dashboard. Widgets are shared with other clients on this dashboard.

In **Quick note**, type text, choose **Record**, or use the waveform button to transcribe a file up to 15 MB. Recordings go to the selected dashboard’s speech service when you choose **Transcribe**. Cancel discards the recording. Pin up to 300 characters or use the note menu to copy, clear or undo a clear.

Use **Settings → Preferences** to schedule briefings and enable Mac notifications while Logios runs. Mac alerts use system notification permissions. The browser dashboard and iPhone have their own notification settings.

## Add your inboxes

In **Settings → Services → Mail**, choose **Gmail with Google**. Follow the links to create a personal Google Desktop app client and enable Gmail API. Select the downloaded JSON in Logios, choose your permissions and sign in through your browser with the Google account that created the client. Keep the Mac app connected to the selected dashboard. You can start read-only. To change access later, choose **Edit** and sign in again. Chat access has its own permission. Disconnecting requests revocation from Google and keeps saved drafts.

For several Hostinger Mail accounts, choose **Add multiple Hostinger inboxes**. Paste a list or AI output containing only mailbox addresses. Review the destination, enter each mailbox’s app password and choose **Test and connect**. Successful accounts stay connected if one fails. Fix that row and choose **Retry remaining**. Skip forwarding aliases. Never paste passwords or a Google JSON file into chat.

For single IMAP accounts, choose Hostinger Mail, iCloud Mail, Fastmail, an eligible Gmail app password or manual IMAP. For manual setup, enter the host without a port. Enter your login and app password privately, then choose **Test and save**. IMAP uses TLS on port 993.

Choose **Add inbox**. Pick a different provider or reuse a previous server. Enter fresh credentials for each inbox. Up to 20 inboxes can appear together. Labels help you filter them in Mail. Use **Edit** to update a label or password. Disconnecting one inbox leaves the others connected.

Outgoing mail is optional on each account. For IMAP, Logios checks SMTP over TLS on port 465 without sending. The iCloud preset is incoming only. When editing an existing inbox, check **Update outgoing settings** to replace its saved SMTP settings. In **Mail**, choose **Compose** or **Reply**, then **Review & send**. Verify the account, recipient, subject and body in the Mac confirmation. Discarding a draft and moving mail to provider Trash also need confirmation. The browser alone cannot approve. On iPhone, tap the pencil in Mail to start a new plain-text message to one recipient. You can save a draft from a paired phone. Sending requires a trusted phone key and an outgoing inbox.

In **Mail**, click the folder name at the top of the list to switch between Inbox, Sent, Drafts and other folders. Use the menu underneath to select an inbox or group. The pencil starts a message (⌘N). Click the chevron by the sender to see recipients and the full date. In narrow windows, **Back** returns to the list.

**Mail** opens on **Needs you**. Direct requests and action alerts appear here. Newsletters and routine updates go to **FYI**. These local rules can make mistakes. Choose **Move to FYI** or **Needs you** on a message to correct it. **All** shows both. Reading a message keeps it in its tab. Choose **Done** to take it out of the inbox.

Open the three dots next to the compose button and choose **Manage groups → Create group**. Name the group and select its addresses. Use the inbox menu to choose a group, all inboxes or one address. An address can be in several groups. Groups belong to this dashboard and leave provider folders alone. **Focus**, **History** and chat use their own filters and access settings.

Choose **Select** to pick individual messages, then Shift-click to extend a range. Use **Done** to clear the selection from the inbox. Open the **Done** folder and choose **Reopen** to move messages back. **Undo** reverses the most recent batch. These changes stay in Logios. Moving a message to the provider’s Trash requires a separate confirmation.

**All mail**, **Archive** and **Sent** load provider history. Press Enter to search beyond loaded messages. Use ⌘F to focus search and the arrow keys to move through the message list. Unread, attachment and draft filters apply to loaded mail. Check for unavailable folders and choose **Load older mail** for more. Drafts and sorting stay on the dashboard.

- Use commas between addresses. Choose **Cc & Bcc** to add copies. Saved copies appear automatically. You can include up to 50 people in total. **Message actions → Reply all** starts with the reply address and copies the original To and Cc recipients except this inbox and duplicates.
- Select text and use the toolbar for bold, italics, underlining, strikethrough, headings, lists, quotations and links. **Clear formatting** removes styling. Formatted messages include a plain-text copy.
- Choose **Attach files**, paste files or drop them into the message. Attach up to 20 files totaling 18 MiB. Provider limits may be lower. **Save draft** keeps files on this dashboard. Attachment contents stay out of chat.
- The Mac review shows every recipient including Bcc, file names and sizes, and the message text with link destinations. Use the Mac to approve formatted messages, multiple recipients and files. The trusted iPhone can still approve simple plain-text replies.
- Select an incoming file to save it. For large mail choose **Load full message and attachments** first. Messages over 36 MiB including encoding need the provider’s app. The reader omits remote images, custom styling and scripts. Use **Show plain text** if the layout looks wrong.

## Control Logios from chat

Open the shield in **Ask** to choose **Allow**, **Ask first** or **Block** for inboxes, machines and actions. Ask first covers one request. Blocking mail or requiring confirmation stops affected inbox rules. Gmail still requires separate consent. Try “Show my open tasks”, “Check my services” or “Pin a note on Home to call Alex”. Setup plans require your review.

Go to **Settings → Machines & Stats** and turn on **Share Mac stats** for the connected dashboard. Open **Machines** to see CPU, memory, disk, cores, uptime and load. Logios remembers each address separately and resumes sharing when you reconnect, including after a restart. Turn off the switch or choose **Stop Sharing** for a disconnected machine to revoke access. Chat requests its own permission for each machine by default.

## Choose AI tools

Chat, email, photos and widgets start off. Discovery shows what is reachable. To check a reply, choose a model under **AI defaults**, save and choose **Test chat**. A previous automatic selection needs an explicit choice after updating.

- **Hermes** — Choose **Settings → Services → Hermes → Open provider guide** for the [CLI installation](https://hermesagent.com/docs/getting-started/installation), provider selection and [API server](https://hermesagent.com/docs/user-guide/features/api-server). Use the gateway key in Logios. Keep your provider login in Hermes. For setup or mail, use a trusted profile and disable API server tools with [hermes tools](https://hermesagent.com/docs/reference/cli-commands).
- **Local models** — Choose **Ollama** or **OpenAI-compatible** in Settings. Follow the download steps or use your own server. Choose a model before assigning tasks.
- **Mark mail done** — Try “Mark all GitHub emails about Codex as done”. Review the matches and choose **Mark done**. Use **Undo** to reopen them or **Continue search** for older matches. This changes their status in Logios and leaves read flags, folders and drafts alone. Check **Ask → Chat access → Organize mail** if this is blocked.
- **Mail in chat** — Choose **Mail options → Ask about mail** or use the normal chat. Try “What needs me in my inboxes?” or “Find email from Alex last week”. Logios shares matching excerpts with your chosen model in pages. Check coverage, expand results to read a message or thread, or choose **Continue search**. A request for all matches can review up to four pages at once. Choose a draft in chat to review it. Only you can send or delete. For optional background sorting, open **Mail → Inbox automation** and select an inbox. Run once or choose **Turn on automation** for new arrivals. Repeat for your second inbox. The running dashboard checks about every 90 seconds, sharing subjects and excerpts for up to eight new items per pass. Usage fees may apply. Check **Drafts** for replies. Choose **Stop automation** on each inbox to stop. Never grant the model independent mail access.
- **Dictation** — Choose local Whisper, an existing speech endpoint or the Linux Docker dashboard. Each Docker host has separate settings. Bundled Hermes and Ollama run together there. Their ports stay private. Model downloads are optional.

ChatGPT is optional. To use it, choose **Settings → AI defaults → Continue with ChatGPT** and continue in your browser. Approve plan usage, return to Logios and choose a model for each task. Save to apply. Chat, photos, widgets and email have separate choices. Selected requests go to OpenAI and count toward your plan. Disconnect to clear local tokens and switch those tasks off. Your other models keep working.

## Optional coding agent help

For advice, choose **Set up with AI → Ask my own AI agent**, pick a topic and copy the task. Keep passwords, pairing codes and the helper file private. For a complete handoff, open **Get help from my AI agent** below your selected tools. Review the plan, including any SSH address you entered. Choose **Copy setup plan** and paste it into your coding agent with terminal access on this Mac. The app does not contact the agent or start installs. The agent can extract the included Logios.app/Contents/Resources/Logios-Setup.zip to a private folder and follow AGENTS.md. Keep the app open while your agent works. For plugin cards the plan includes the temporary dashboard port. The bundled helper can test and save cards with your approval. Copy a fresh plan after a restart. Check the target, downloads, costs and proposed changes before approving. Enter passwords and keys privately in Logios. Revisit **Settings → Preferences → Resume setup** to adjust your choices during this session.

## Services

Open Settings to connect or disconnect services, choose AI models and manage dashboard cards. Logios uses the local Rust beta profile at ~/.local/share/logios-rust. The profile contains messages and the keys that protect saved credentials. Keep it private and encrypt backups.

Choose **+ Custom** to make a shortcut, a health check or a JSON card without writing any code. For a JSON card, enter a service URL and a check URL on the same origin. Use **Find fields** or type up to six mappings such as **Running = stats.running**. Review the data and choose **Test and save**.

Open a saved card and choose **Copy template** to copy its JSON. Check names and mappings before sharing. In **+ Custom → Plugin template**, paste the JSON and choose **Load template**. Review each field, supply your own trusted URL and optional credential, then save. Templates cannot supply destinations, credentials or executable code.

## Keyboard shortcuts

Press **⌘,** and choose **Shortcuts**. Click the current keys or **Record…**, then press a combination with Control, Option or Command. Changes apply immediately and persist when you quit. Escape cancels editing. Delete or the small × clears one shortcut. **Restore Defaults** sets Dictate to ⌃⇧Space and Proofread Selection to ⌃⌘G and clears other assignments. Hold Fn is a separate switch.

If a combination is unavailable, choose different keys. Check **System Settings → Keyboard → Keyboard Shortcuts** and quit any other app using the same combination. Click **Retry** for shortcuts that failed at startup. Some apps intercept key presses before Logios can see them.

## Typo Bouncer

Select text in another app and press the Proofread shortcut (initially **Control-Command-G**) or choose **Proofread Selection** or **Improve Sentences** from the menu. Allow Accessibility when prompted and retry. Review the changes, then copy or apply them. Logios checks that the original field and selection still match before pasting.

Apple Intelligence is the default. To use your own AI, connect Ollama, an OpenAI-compatible provider or ChatGPT in Settings. Choose **Settings → Proofreading → Choose Logios Model…** and verify the provider address. Each request sends selected text to the provider you confirm. Switch back to **This Mac** at any time. Relaunching resets proofreading to this Mac. The standalone Typo Bouncer app remains independent.

## Dictation

Open **Settings → Dictation** to change your shortcut and choose where recordings go. Choose **Test Fn**, hold Fn alone, then release it. Choose **End Test** to resume dictation. The microphone stays off during this test.

- **Cohere on paired server** sends recordings to the separately paired Logios Dictation server. **Check Again** checks the connection. **Test dictation** sends a generated phrase to the selected model and shows what came back.
- **Cohere + Mac fallback** tries the same server first. If it fails, local Whisper can transcribe the recording. The test shows which engine responded.
- **Whisper on This Mac** keeps recordings on the Mac and works offline once installed.
- **Mac dashboard provider** sends audio to the address you confirmed from the Mac dashboard. That provider can be remote. Select it again to confirm a new address.
- **Whisper on [server name]** uses built-in Whisper through that server’s private dashboard connection. Keep the dashboard connected.

**Test dictation** checks the engine chosen for your shortcut. When the dashboard uses a different engine, **Test dashboard** sends a generated phrase to the open dashboard’s speech service. This checks that service even if your shortcut uses a different engine. **Use for Mac dictation…** asks you to confirm the destination before sending any recordings.

To transcribe on your Mac, choose **Whisper on This Mac**. Expand **Set up local Whisper**, install whisper-cli with `brew install whisper-cpp`, download a compatible Whisper model and select its .bin file with **Choose Model…**. The default location is ~/.cache/whisper/ggml-small.bin. These are separate downloads. Apple Intelligence handles writing assistance.

1. Allow the microphone in **Settings → Permissions**. By default Logios copies your transcript on this Mac. Paste with ⌘V. Fn works without Input Monitoring or Accessibility. To insert into the original field, turn on **Settings → Dictation → Paste automatically** and allow Accessibility for Logios. This broad macOS permission also enables proofreading selected text. Hermes cannot use it through Logios. Web editors and T3 Code receive a single paste. If the editor changes or you see **Check text**, look in the original field. If the text is missing, choose **Copy Last Transcript** from the menu bar and paste it manually.
2. Tap **Control-Shift-Space** once to start dictating and again to finish. You can also hold the combination while speaking, or choose **Start Dictation** in the menu bar. Escape cancels a recording.
3. With **Hold Fn to dictate** on, hold Fn alone and release to finish. If it opens emoji, set the globe key action to **Do Nothing** in macOS Keyboard settings. Check the Wispr Flow option in **Shortcuts** if Fn is paused.

The dictionary, pairing and certificate are shared with Logios Dictation. Audio sample storage is opt-in.
