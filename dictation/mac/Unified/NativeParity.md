# Native Mac dashboard checklist

The migration starts at installed beta 50, a05ced7386a5e1c88e336d27f392d37c2e71894a. The Swift app renders both the local companion and a connected SSH or Docker dashboard. Each connection owns a separate session, approval key, inbox, conversation, Home layout and settings. The existing Rust binary still serves the separate browser dashboard and iPhone APIs. The Mac app has no web runtime, script bridge or browser fallback for app screens.

## Implemented surfaces

- [x] Window and session lifecycle. First launch, companion retry, login, sign out, expired session, machine menu, connection failure, cancellation, retry, disconnect, command palette, compact navigation, keyboard shortcuts, Dock, menu bar and Settings.
- [x] Home. Briefing and schedule, mail queue, service status, installed apps, task and monitoring cards, threads, machines, shortcuts, inbox, limits, usage and quick notes with recording, audio import, clear, undo and copy. Per-machine order and hidden cards. Drag handles and keyboard-accessible move buttons. Widget gallery, pin, size, move, remove, restore, delete, preview, edit and AI generation. Rust supplies static images for shared widgets.
- [x] Mail. All inboxes, address and group filters, create, edit and remove group, Needs you, FYI, All, Drafts, Done, Archive, Sent, All mail, history search and pagination, Focus, waiting, priority correction, automation, loaded and provider search, filters, full content and downloads. AppKit table, arrows, manual selection, Command-click, Shift range, select all, Done, Reopen and Undo.
- [x] Drafts. Compose, reply, reply all, sender, To, Cc, Bcc, TextKit formatting, links, paste, drop and file picker, remove file, draft revisions and model suggestions. Native review binds the action, account, recipients, text, formatting and attachments to the current session. Discard and provider Trash also require review.
- [x] Ask. Split and compact chat, scoped text and photo models, photo previews, queued route checks, dictation, streaming, named run recovery, stop, queue, retry, reset, feed, rich text, code, tables, mail results, drafts, one-time access, follow-ups and confirmation. Formatted messages use inert text and links without active HTML or remote image loads.
- [x] Code and Machines. Usage charts, projects, provider and text filters, thread status, parent and child navigation, thread details, T3 links, subscription presets and custom plans, edits, price, pause and limits. Device search, service status, resources, sessions, address details and Mac sharing.
- [x] Services. Catalog, forms, service help, installed endpoints, test, save, replace, disconnect, custom discovery, shortcut, JSON fields, plugin template import and export. Mail accounts, IMAP and SMTP, Hostinger bulk setup, Google client import and consent. Private provider authorization opens in the system browser.
- [x] AI defaults, Chat access and Preferences. Routes, provider setup, ChatGPT connection, model downloads, test chat, mail consent, permission modes, briefings, service alerts, native notification opt-in and test, device push test, Home visibility, FreeScout instructions, guide, setup re-entry and sign out.
- [x] Setup. Welcome, tour, manual and AI-assisted selection, goal, machine choices and plan review. Spare computer guidance, SSH, Tailscale, local pairing, hardware check, Docker profiles, separate ports, install, update, status and recovery, existing dashboard, Hermes device sign-in, model choice, Terminal and agent handoff. The Mac owns the installation target and confirmation.
- [x] Existing Mac integration. Dictation and Fn, microphone and permissions, speech testing, shortcuts, proofreading, dictionary and snippets, general preferences, launch settings, saved machines and startup, optional stats, Hermes model switcher, phone QR and revocation.
- [x] Signed bundle launch, native regression suite, local and simulated SSH fixtures, 288-message timing and visual review.

## Beta 53 verification

The 27 December 2026 package uses Mac code at 782b6fd. The package checksum, signing, framework guard, embedded installer, isolated launch and full native suite passed. The previous beta was ad hoc signed. A separate copy of that earlier binary and beta 53 signed with the same Developer ID satisfied each other’s designated requirements. The original ad hoc build did not. The installed beta reconnected to the local companion and the SSH dashboard. The test did not reset or grant any privacy permissions.

The run captured 58 native screens and 122 navigation frames. The empty inbox fixture includes older mail, a selected inbox with only FYI messages and an unrelated offline inbox. It covers the wide and compact Needs you views, switching to All, search without matches and the actual new message sheet. A 288-message inbox took 4.86 ms median and 5.84 ms p95 from mouse-down to reader layout. Including the separate display flush it took 7.97 ms median and 9.82 ms p95.

The paired phone listener now accepts creation of a single-recipient plain-text draft. Sending still needs a separate trusted signature. Nine isolated Rust integration tests and the Swift contract checks passed, including a Swift decode and comparison of a synthetic Rust draft. The signed iPhone release build installed over the original developer app. The iPhone UI, live mail, device trust and real sends were left for the owner.

## Beta 52 verification

The 27 December 2026 package uses Mac code at 544f292. Its Rust companion matches the beta 50 and 51 app bundles byte for byte. The checksum, deep signature, framework guard, isolated launch and full native regression suite passed. The installed copy reconnected to its local companion and the existing SSH tunnel.

The suite recorded 53 native windows and sheets and 119 frames of the moving title bar selection. The checks cover the displayed Ask model, empty and populated drafts, the compact composer and split window, a multiline prompt, sender details, Cc and Bcc, long subjects and narrow mail layouts. Shift-Return in the active Ask editor inserted a newline over a selection. Return submitted the message exactly once to the test server.

The 288-message fixture used 30 AppKit clicks across two inboxes. Layout took 4.82 ms at the median and 5.82 ms at the 95th percentile. Including a separate display flush, the median was 7.44 ms and the 95th percentile was 9.73 ms.

## Beta 51 verification

The 27 December 2026 run used the Mac code at b46208d and the byte-identical Rust companion from beta 50. The ZIP passed checksum, deep signature and framework checks. The packaged executable started with a temporary profile. The native regression suite passed with Swift 6 warnings treated as errors. It captured 45 window and sheet views including compact layouts and a simulated server.

The 288-message fixture exercised 30 AppKit table clicks across two inboxes. Layout took 6.34 ms at the median and 7.56 ms at the 95th percentile. Including the separate display flush, the median was 12.97 ms and the 95th percentile was 15.44 ms. Beta 50 recorded 8 ms to layout in its browser harness. The two harnesses use different event loops.

The installed app relaunched with its existing profile. Process and connection metadata confirmed that it reached both its local companion and the existing SSH tunnel. No server update was needed.

## How to verify

Run the Mac scripts from dictation/mac on Apple silicon with the macOS 27 SDK. Scripts/build-unified accepts either the standalone Rust dashboard archive or a previous unified Mac archive, paired with its SHA-256 file. Use a fresh output name. Scripts/check-unified accepts the resulting ZIP. Set TUTORIAL_SHOTS to a private, existing folder for optional PNG captures.

The build uses the single available Developer ID Application identity or an explicit SIGN_IDENTITY. Without a certificate it warns and signs ad hoc. The package check compares the new app with the installed beta’s certificate requirement where available. To compare against a different previous bundle, set LOGIOS_PREVIOUS_APP to its path. It verifies the app signature and linked frameworks, runs the packaged executable with an isolated companion, tests the speech helper and validates the installer payload. The separate Swift 6 test executable uses the production views, a non-key AppKit window, synthetic credentials and private temporary profiles. A loopback model and speech fixture, two bundled Rust processes, a simulated SSH command and an isolated 288-message mailbox drive the tests. Fixture mode substitutes review decisions and shortcut registration. It never submits an approved send.

The mail timing starts at a table mouse-down. It records when the new reader is laid out and the selected row agrees, then times a separate display flush. It excludes network fetches. Beta 50's browser benchmark ended at layout. Neither measurement is physical display latency.

Live OAuth, a real inbox, production SSH or Docker changes, provider billing, microphone permission prompts, notification delivery and phone pairing require separate owner checks. The simulated server does not establish that a specific live server is reachable. The browser remains independent. The iPhone composer uses a dedicated draft endpoint and the existing signed send path.
