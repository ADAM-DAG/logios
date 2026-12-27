# Mac dashboard migration from beta 50

Base a05ced7386a5e1c88e336d27f392d37c2e71894a. Scope is the unified Apple silicon app. The separate browser, installer dashboard and iPhone continue to use the same Rust contracts. Check marks track implementation. See the verification notes for actual coverage.

- [ ] Window lifecycle, local companion, isolated SSH and Docker login, cancel, expiry, retry, sign out, host switch, navigation, palette and keyboard commands.
- [ ] Home briefing, mail queue, service checks and links, tasks, monitoring, threads, machines, shortcuts, inbox, limits, usage, notes, widget generation, editing, sizes, layout and gallery.
- [ ] Mail accounts, groups, buckets, filters, provider folders, search, pagination, Focus, imported History, full messages, attachments, selection, batch status, undo, labels and automation.
- [ ] Compose, reply all, recipients, formatting, files, draft revisions, writing assistance and signed send, discard and trash.
- [ ] Ask, streams, reconnect, stop, queue, retry, reset, models, photos, dictation, mail results, confirmation and permissions.
- [ ] Code activity and details, usage and plans, Machines stats, services and sessions.
- [ ] Service catalog and forms, custom discovery and templates, IMAP, SMTP, bulk mail, Google OAuth, speech, AI defaults, ChatGPT, test and download, schedules, alerts and notifications.
- [ ] Welcome, tour, manual and AI setup, goal and plan review, host checks, Linux pairing, stack plan and install, recovery, Hermes login, agent handoff.
- [ ] Existing native Mac panes, dictation and Fn, shortcuts, proofreading, menu bar, Dock, stats sharing, phone pairing and Hermes models.
- [ ] Packaging, native regression tests, local and SSH fixtures, 288-message timing and visual review.
