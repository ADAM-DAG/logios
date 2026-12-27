# Logios for iOS

The dashboard uses SwiftUI, iOS 26 or newer, Swift 6, Xcode and XcodeGen. It includes a WidgetKit extension. Build from source using your own signing identity. No Apple account or signing key is included.

## Connect

1. Set up a private trusted HTTPS origin as described in the [server guide](../../README.md). Verify the web sign-in from Safari on the phone.
2. In this directory run `xcodegen generate` and open the generated project. Build the Logios scheme for Simulator to inspect the pairing screen.
3. For a device, replace `org.example.logios` throughout this directory with a unique reverse-domain ID before generation. Set your team on both targets and register the same App Group in both. Configure the Push Notifications capability for the signed targets. Without push entitlements, remove the aps-environment entries from both entitlements files for a local build. Build and run on your phone.
4. Enter the private origin and the key from `python3 logios.py key`. The app and widget use the shared group for Keychain access. Use the gear on Home to reconnect. Use a separate install for a different owner. Cached snapshots, chats and drafts can survive a change of server.

## Optional notifications and live updates

For basic alerts without signing an app, use [Home Screen Web Push](../../README.md#phones-and-push). The two channels are independent. Native push requires the APNs credentials for the team and bundle that signed the app. Keep the key outside the source tree and never bundle it in the app.

In the server's private configuration directory, place your Apple APNs signing key as `apns.p8` and an `apns.json` object with string fields `team`, `keyId`, and `bundle` (the main app's bundle ID). Protect both files, then run `python3 logios.py provision` on the server. Open Mail and allow notifications. After granting access, reopen the app if you provisioned push later. A generic alert is sent for new unread messages detected after the initial inbox poll. No message bodies are included.

Use **Services → iPhone app → Send iPhone test** to check Apple acceptance. WidgetKit subscriptions, Live Activity updates, scheduled briefing alerts and workflow failure notices also use your Apple credentials. Test delivery on a physical device. A reply preview can appear on the lock screen. Keep notifications private if your messages are sensitive.

The server supports text and photo chat, rendered Home widgets, multiple inboxes, scheduled briefings and signed replies. Widgets render a limited set of text tags. The app can be built directly from Xcode. No App Store or TestFlight upload is needed to test on your own device.

## Mail and Hermes on iPhone

A fresh installation opens the connection form before starting dashboard requests. Use the dashboard’s private HTTPS origin and enter your access key on the phone. The Mac app’s local SSH tunnel is only accessible from the Mac.

In Mail, use the filter button to switch inboxes and create or edit shared groups. Long-press a message to move it between Need you and FYI. Open formatted drafts, files and multi-recipient drafts on the Mac to make changes or send.

Expand a Hermes search result to read a message or thread, draft a reply, or mark mail done. Only the latest reply can request a one-time approval. Review the listed messages before confirming a status change. Search context and approvals expire on the server.

For the offline compatibility checks, run these commands from this directory on the Mac.

```sh
swiftc -swift-version 6 Shared/Models.swift Logios/Core/ChatMail.swift Logios/Core/Inbox.swift Tests/Contracts.swift -o "${TMPDIR:-/tmp}/logios-contracts"
"${TMPDIR:-/tmp}/logios-contracts"
```
