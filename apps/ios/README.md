# Logios for iOS

The dashboard uses SwiftUI, iOS 26 or newer, Swift 6, Xcode and XcodeGen. It includes a WidgetKit extension. Build from source using your own signing identity. No Apple account or signing key is included.

## Connect

1. For one-scan pairing on the default Linux stack, enable the private endpoint below. An existing private HTTPS dashboard also supports manual connection.
2. In this directory run `xcodegen generate` and open the generated project. Build the Logios scheme for Simulator to inspect the pairing screen.
3. For a device, replace `org.example.logios` throughout this directory with a unique reverse-domain ID before generation. Set your team on both targets and register the same App Group in both. Configure the Push Notifications capability for the signed targets. Without push entitlements, remove the aps-environment entries from both entitlements files for a local build. Build and run on your phone.
4. On the connected Mac, choose **Settings → Machines & Stats → Pair iPhone**. On the iPhone, connect to the same Tailscale network and choose **Scan QR Code** in Logios. For a separate, manually configured HTTPS dashboard, choose **Connect manually** and enter its origin and the key from `python3 logios.py key`. The app and widget use the shared group for Keychain access. Use the gear on Home to reconnect. QR pairing uses a limited phone credential. A manually entered owner key grants full dashboard access. Keep the device private. Caches are separated by server and credential. A rejected credential stops access to that cache, but revocation cannot remotely erase offline data.

## Unsigned IPA

The [beta release](https://github.com/ADAM-DAG/logios/releases/tag/v0.9.0-beta.54) includes an unsigned iPhone archive for people who manage their own signing. It cannot be installed by tapping the download. Building from source in Xcode is the simplest way to choose the capabilities that match your account.

If you sign the IPA, keep the widget extension. For an app ID such as `com.example.personal.logios`, use `com.example.personal.logios.widgets` for the widget and `group.com.example.personal.logios` as the App Group on both targets. Replace the example with your registered IDs. Use matching entitlements and provisioning profiles. Sign the extension first, then the containing app. Push requires your own configuration. Never share a provisioned build or upload your keys to a signing website.

To reproduce the unsigned archive on a Mac with Xcode and XcodeGen, run `apps/ios/scripts/unsigned-ipa /tmp/Logios-unsigned.ipa` from the repository root. It builds the committed revision in a fresh directory and checks the package for embedded signatures and provisioning files.

## Private phone endpoint

On the Linux host, enable HTTPS in your tailnet, restrict tailnet access to your devices and make sure ports 18784 and 8444 are available. Add `LOGIOS_PHONE_HOST=machine.tailnet.ts.net:8444` to the private stack.env with your actual Tailscale DNS name. Run `python3 logios.py update-dashboard` with this version, then `tailscale serve --bg --https=8444 http://127.0.0.1:18784`. Keep Funnel off. No change to the Mac tunnel or dashboard origin is necessary.

The QR code expires after two minutes. Keep it private. Requesting another invalidates the unused code. Successful pairing replaces the previous phone. **Revoke Access** invalidates both the phone credential and any pending code. It also invalidates the paired push destination. Mail signing approvals are separate. A disconnected phone may retain previously downloaded data. To turn off the endpoint, revoke access first, then run `tailscale serve --https=8444 off`, remove the phone host setting and update the dashboard again.

## Optional notifications and live updates

For basic alerts without signing an app, use [Home Screen Web Push](../../README.md#phones-and-push). The two channels are independent. Native push requires the APNs credentials for the team and bundle that signed the app. Keep the key outside the source tree and never bundle it in the app.

In the server's private configuration directory, place your Apple APNs signing key as `apns.p8` and an `apns.json` object with string fields `team`, `keyId`, and `bundle` (the main app's bundle ID). Protect both files, then run `python3 logios.py provision` on the server. Open Mail and allow notifications. After granting access, reopen the app if you provisioned push later. A generic alert is sent for new unread messages detected after the initial inbox poll. No message bodies are included.

Use **Services → iPhone app → Send iPhone test** to check Apple acceptance. WidgetKit subscriptions, Live Activity updates, scheduled briefing alerts and workflow failure notices also use your Apple credentials. Test delivery on a physical device. Live Activities show progress without reply text. Hide notification previews if service status is sensitive.

The server supports text and photo chat, rendered Home widgets, multiple inboxes, scheduled briefings and signed replies. Widgets render a limited set of text tags. The app can be built directly from Xcode. No App Store or TestFlight upload is needed to test on your own device.

## Mail and Hermes on iPhone

A fresh installation opens the scanner setup before making dashboard requests. After pairing, the iPhone contacts the selected HTTPS origin directly, even while the Mac is asleep. The dashboard refresh includes mail summaries and plain draft text. Opening a conversation fetches its contents. Home and the widget do not prefetch conversations.

In Mail, use the filter button to switch inboxes and create or edit shared groups. Long-press a message to move it between Need you and FYI. Open formatted drafts, files and multi-recipient drafts on the Mac to make changes or send.

In **Mail**, tap the pencil, check **From** and enter one recipient and a plain-text message. Save it to **Drafts** or tap the arrow, review the recipient and confirm **Send**. Undo is available for five seconds. Sending requires an outgoing inbox and a trusted phone key. Compare the ID in Drafts before running `python3 logios.py trust --phone PHONE_ID` on your server.

Tap the model name below **Hermes** to change the model for chat. The iPhone remembers your choice. Choose **Default** for tasks that need the dashboard’s approved chat route, including connected mail. Photos keep their own route. The Hermes microphone requires on-device recognition for the selected language.

Expand a Hermes search result to read a message or thread, draft a reply, or mark mail done. Only the latest reply can request a one-time approval. Review the listed messages before confirming a status change. Search context and approvals expire on the server.

For the offline compatibility checks, run these commands from this directory on the Mac.

```sh
swiftc -warnings-as-errors -swift-version 6 Shared/Models.swift Shared/PhoneInvitation.swift Shared/ConnectionPolicy.swift Logios/Core/ChatMail.swift Logios/Core/ChatStreamStatus.swift Logios/Core/Inbox.swift Tests/Contracts.swift -o "${TMPDIR:-/tmp}/logios-contracts"
"${TMPDIR:-/tmp}/logios-contracts"
```

To check the Swift decoder against a live test response, build the Rust dashboard, then run this from the repository root with `LOGIOS_RUST_BINARY` set to the absolute path of the executable. The fixture uses two synthetic TLS inboxes and a local outgoing mail server.

```sh
LOGIOS_IOS_CONTRACTS="${TMPDIR:-/tmp}/logios-contracts" node --test tests/mail.test.mjs
```
