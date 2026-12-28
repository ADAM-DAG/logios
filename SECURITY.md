# Security and privacy

Logios is a single-owner beta for a trusted host and private devices. Keep the dashboard on loopback or behind private HTTPS. Restrict which devices can reach it. Treat the owner key, the host login and Docker access as administration rights.

## Reporting a problem

Use **Security → Report a vulnerability** on GitHub if available, or contact the maintainer privately. Include the commit, platform and setup mode. Describe the unexpected behavior with synthetic data. Keep credentials, pairing codes, addresses, screenshots of real accounts, mail, audio, configuration files and raw logs out of public issues.

## What can use the Mac

[Accessibility](https://support.apple.com/guide/mac-help/allow-accessibility-apps-to-access-your-mac-mh43185/mac) is a broad macOS grant to the installed app. Logios uses it for dictation insertion and selection-based writing tools. The dashboard and Hermes have no command to operate this interface, type into other apps or read the Mac clipboard. The bundled Hermes API is configured without tools. External agents, plugins and older installations can have their own permissions. Check their configuration separately.

New installations copy a transcript on this Mac for manual paste. A saved automatic paste choice is preserved. To use the least access, turn off **Logios → Settings → Dictation → Paste automatically** and disable Logios in **System Settings → Privacy & Security → Accessibility**. Dictation with manual paste still works. Other local apps with clipboard access can read copied text.

Automatic insertion checks the original app and focused field and avoids secure input. Native fields can accept a direct edit. Web editors and T3 Code use a single ⌘V sent to the original app. Logios temporarily puts the text on the local clipboard and restores the previous items if the clipboard is unchanged. For confirmation, it checks the caret and reads back just the inserted range locally. If you see **Check text**, look in the editor before using **Copy Last Transcript** to avoid a duplicate. Review text before pasting in a terminal.

## Where data goes

| Choice | What leaves the device |
| --- | --- |
| Dictation | Local Whisper processes audio on the Mac. A paired or dashboard speech service receives audio when selected. The optional CPU service decodes one self-contained clip in memory, limits it to five minutes and skips silence. It downloads a pinned model for first use and checks its local cache first. The web app replaces recording file names, but audio files can contain their own metadata. Live processing can send partial audio before you finish. Cancellation cannot recall data already sent. Audio sample storage is optional. |
| Writing and chat | A selected remote writing model receives the text you submit. Chat and photos use their selected routes. Logios re-encodes photos sent in chat. Mail attachments retain their original contents. A configured gateway may forward requests to another provider. Review retention and charges before connecting. |
| Mail | The dashboard checks configured inboxes. AI summaries, replies and automation can share message text with the selected model. Review the shield in Ask and each inbox. New grants start at **Ask first**. Existing choices persist. Keep mail AI off unless you trust the destination. |
| iPhone and widgets | The app connects to the configured HTTPS server. Refreshes can include mail summaries, plain draft text, service status, enabled activity reports and widget data. Opening a conversation fetches its contents. Device caches can remain available offline. The app excludes its chat archive and widget caches from backups and keeps pairing credentials in the device keychain. |
| Machine reports and notifications | Optional reports include machine names, status, project and thread titles, usage and limits. Push providers receive device identifiers and delivery metadata. Live Activities omit reply text. |

Use the [phone pairing guide](apps/ios/README.md) to choose the restricted QR connection. A code is single-use and expires after two minutes. Pairing another phone replaces the previous one. Manual setup with an owner key grants full dashboard access. Mail sending uses a separate trusted signing key. Verify the device ID before approving it. Review recipients and drafts before sending.

## Protect and recover an installation

- Keep the entire private configuration, application profile and data volumes out of Git and shared drives. Service secrets, push registrations and local ChatGPT grants use a separate profile key. Mail passwords and Google grants use their own keys. The profile also holds messages, drafts, attachments and other private data in readable form. Anyone with the full profile can recover saved credentials.
- Encrypt backups. Preserve the matching profile, keys and data together. Keep the backup recovery key separately. Back up before updating. An upgrade can migrate credentials on startup. Restore a matching backup before going back to an older version.
- For a lost phone, use **Revoke Access** on the connected Mac. Run `python3 logios.py revoke` against the same dashboard to withdraw mail signing trust. If an owner key was shared or lost, use `python3 logios.py rotate` on that installation and reconnect trusted devices. Revocation cannot erase downloaded data or recall notifications already sent.
- For an exposed service credential, revoke it with the provider and reconnect with the narrowest permissions available. Check previous copies, logs and backups. Never print live credentials in a report.

## Before publishing source

Run these checks in a clean checkout with all intended branches and tags fetched. Review staged names and the diff. The first check reads the Git index. The second requires Gitleaks and scans reachable history with redacted output.

```sh
git diff --cached --stat
python3 scripts/check_publication.py
gitleaks git --log-opts="-m --full-history --branches --remotes --tags" --redact=100 --ignore-gitleaks-allow .
```

Check release archives, pull request discussions and CI artifacts separately. Secret scanners can miss credentials. If a secret reached a remote, revoke it first and follow [GitHub's removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository). Review [licenses and redistribution](LICENSES.md) for the exact files being shared. Use tracked source for archives and keep local profiles and environments outside the build.
