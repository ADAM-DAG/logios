# Logios for iOS

The dashboard uses SwiftUI, iOS 26 or newer, Swift 6, Xcode and XcodeGen. It includes a WidgetKit extension. Build from source using your own signing identity. No Apple account or signing key is included.

## Connect

1. Set up a private trusted HTTPS origin as described in the [server guide](../../README.md). Verify the web sign-in from Safari on the phone.
2. In this directory run `xcodegen generate` and open the generated project. Build the Logios scheme for Simulator to inspect the pairing screen.
3. For a device, replace `org.example.logios` throughout this directory with a unique reverse-domain ID before generation. Set your team on both targets and register the same App Group in both. Configure the Push Notifications capability for the signed targets. Without push entitlements, remove the aps-environment entries from both entitlements files for a local build. Build and run on your phone.
4. Enter the private origin and the key from `python3 logios.py key`. The app and widget use the shared group for Keychain access. Use the gear on Home to reconnect. Use a separate install for a different owner. Cached snapshots, chats and drafts can survive a change of server.

## Optional incoming mail notifications

In the server's private configuration directory, place your Apple APNs signing key as `apns.p8` and an `apns.json` object with string fields `team`, `keyId`, and `bundle` (the main app's bundle ID). Protect both files, then run `python3 logios.py provision` on the server. Open Mail and allow notifications. After granting access, reopen the app if you provisioned push later. A generic alert is sent for new unread messages detected after the initial inbox poll. No message bodies are included.

The portable backend supports the snapshot, plain-text mail, local reply drafts, signed actions, notifications for new mail and text chat. Custom HTML widgets, media chat, Live Activity updates and scheduled briefings from the original personal backend are not connected in this preview. A self-signed local build is not a distribution channel. No App Store or TestFlight upload is needed to test from Xcode.
