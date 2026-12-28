# Logios Dictation on Android and iOS

A standalone Flutter recorder for the [private dictation service](../server). Record a thought, then copy the transcript into another app. This first version has no keyboard extension or offline engine.

## Pair

1. On a paired Mac, run `python3 tool/pair.py /private/path/logios.pair.json` with a new file in a private folder outside the repo. Use a directory that is not backed up to cloud storage.
2. Transfer the file privately to the phone. It contains a live bearer token. Keep it out of chat, Git, screenshots and shared drives.
3. Connect the phone to your tailnet. Choose the file inside Logios Dictation. After confirming pairing, remove the exported copies. The app saves the connection information in platform secure storage. iOS binds the keychain item to this device. Android excludes app storage from cloud backup and device transfer. Pair a new phone separately. Forget server clears the local copy. Rotate the server token if a copy leaks.

The client records 16 kHz mono PCM into memory, wraps it as WAV and posts it over pinned HTTPS after you tap Stop. Leaving the app during recording cancels capture. Copying uses the local clipboard on iOS. Android marks the clip as sensitive on supported versions. Other apps with clipboard access may still read it. The limit is 4 minutes 55 seconds. Use the menu for verbatim mode or turn off automatic language detection using the language selector.

## Build and check

Developed with Flutter 3.47.8. Use `flutter pub get`, `flutter analyze` and `flutter test`. Use `flutter build apk --debug` for Android or `flutter build ios --simulator` on macOS. Physical iOS devices need your own signing team. To exercise the real network client on a paired Mac, run `dart tool/probe.dart example.pcm` with raw little-endian 16 kHz mono test audio. The probe checks the response and rejection of a wrong certificate without logging the transcript.

## License

MIT for the original application code. Flutter and the file_selector, record and flutter_secure_storage plugins have their own permissive licenses. Retain the applicable third-party notices when distributing builds. No model files or server credentials are bundled.
