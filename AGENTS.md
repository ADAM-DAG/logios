# Installing Logios for someone

Work from the extracted folder containing `logios.py`. Use Python 3.9+ and the agent CLI. No SDK, UI automation, GitHub token or local Docker install is needed to control a Linux server.

## Choose a target

- Use the machine the owner named. If unclear, ask whether the target is this device or an SSH host. Include `--ssh user@server` on **every** remote command. Never fall back to a local install after a connection error.
- The target needs Python 3.9+, Docker and the Compose plugin, with permission to run Docker. Use existing SSH keys or an agent. The owner should verify the SSH host key privately on first use. A Tailscale hostname works when the tailnet permits SSH. Do not disable SSH verification, open firewall ports or request credentials in chat.
- If the owner already picked the services, use that selection. Otherwise ask once. Use `--services core` for the Docker dashboard with existing providers. For the full stack use `--services ai,voice,automation --starter-models`. Any subset of the three names works. Omit `--starter-models` to skip downloading Qwen. Automation installs n8n under its own [terms](LICENSES.md). The full stack needs roughly 20 GB free and 12 GB of available RAM on the Docker host. Check the actual Docker storage location. The JSON disk figure measures the source filesystem.

## Run and verify

For a remote full install, substitute the confirmed host and selection. For local setup omit `--ssh user@server` throughout. On Windows use `py -3` in place of `python3`.

```sh
python3 logios.py agent plan --ssh user@server --services ai,voice,automation --starter-models
python3 logios.py agent apply --ssh user@server --services ai,voice,automation --starter-models
python3 logios.py agent status --ssh user@server
```

1. Read the single JSON result. Check the exit code, `ok`, `issues`, host, project, ports, resource figures, current services and action. Planning runs checks in a temporary directory on SSH targets. It creates no stack. If prerequisites are missing, resolve them within the owner's permissions, then plan again.
2. On an existing installation, confirm any changes with the owner. Applying rebuilds and resumes the project with its saved volumes. Omitting services preserves the existing selection, or chooses core on first install. To deliberately change services, pass `--reconfigure` and the complete desired selection to both plan and apply. This stops excluded services. For a separate install use `--instance demo --port 19887 --n8n-port 19679` with unused ports. Keep the same instance on every command including connect.
3. Apply only after a successful plan. A nonzero exit indicates failure. Consult `state`, `issues` and `next`. After fixing a failure, repeat the same plan and apply. Never delete volumes, reset credentials, prune Docker or modify unrelated projects as a retry. To stop a requested instance use `python3 logios.py agent stop --ssh user@server`.
4. Verify `state` is `ready` and the dashboard and chosen services show `up` in `checks`. This checks connectivity. A model inference, actual mail delivery and device pairing need separate verification.
5. Give the owner the exact **connect command** below, including their host and instance. Let them run it privately in Terminal. Keep the terminal open for SSH. The owner completes n8n account creation, provider sign-ins, mail and device pairing in private.

```sh
python3 logios.py connect --ssh user@server
```

Never collect or post private links, session cookies, API keys, pairing files, owner keys, raw logs or expanded Compose configuration. The interactive launcher, `connect`, `ticket` and `key` are for the owner. Keep public access off. See the [README](README.md) for private HTTPS, provisioning and client builds.

## Optional connections

The installer reports optional connections that need attention in `attention`. A ready stack can have an offline external provider. Inspect `checks` and report any affected names separately. Avoid reinstalling a healthy stack to fix a provider. The owner can connect GitHub, Vikunja and Home Assistant in **Your services** using [the connection guide](README.md#connect-your-tools). These are read-only dashboard connections. Keep tokens out of prompts and command arguments.

## Notifications

For browser alerts, help the owner configure private HTTPS as described in [Phones and push](README.md#phones-and-push). On iPhone, have them add the site to the Home Screen, open that icon, sign in and choose **Services → Web notifications → Enable on this device → Send web test**. Permission and confirmation on the receiving device belong to the owner. For native push, follow [the iPhone guide](apps/ios/README.md) with their own signing team. Never ask for a signing key in chat. Report service acceptance separately from confirmed delivery.

## Maintaining the installer

Run `python3 -m unittest discover tests`, `npm ci`, `npm run build`, `npm test`, `node tests/connections-ui.mjs` and `node tests/setup.mjs` on a disposable test host. The server transfer checks the digests in `installer/server.sha256`. After reviewing and staging intentional server changes, run `python3 scripts/server_manifest.py`, review the resulting transfer list, and stage that file too. Never regenerate the manifest to bypass a mismatch during installation.

The wizard must work before Node is installed. Its theme and icon assets come from the dashboard. After changing the design tokens or icon selection, run `node scripts/installer_assets.mjs` with dependencies installed, then refresh the server manifest. Use `node scripts/installer_assets.mjs --check` to verify the generated assets.
