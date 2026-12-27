import SwiftUI

/// The Mail tab: its own stack around the mail list.
struct MailView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        @Bindable var store = store
        NavigationStack(path: $store.mailPath) {
            MailContent().routes()
        }
    }
}

/// Mail (Logios): Need you / FYI / Drafts / Handled. Swipe right for Waiting, left for Done.
struct MailContent: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var newMessage = false
    @State private var confirmAll = false
    @State private var editingGroup: Inbox.Group?

    private static let projectOrder = ["Personal"]

    var body: some View {
        content
            .background(Palette.bg)
            .navigationTitle("Mail")
            .toolbarTitleDisplayMode(.inlineLarge)
            .toolbar { toolbar }
            .safeAreaInset(edge: .top, spacing: 0) { picker.background(Palette.bg) }
            .sheet(isPresented: $newMessage) {
                NewMessageView()
            }
            .sheet(item: $editingGroup) { group in
                InboxGroupEditor(inbox: store.inbox, group: group)
                    .presentationDetents([.medium, .large])
            }
            .task { await store.loadInbox() }
            .refreshable {
                await store.refresh()
                await store.loadInbox()
            }
            .confirmationDialog("Mark all \(store.visibleMails().count) as done?", isPresented: $confirmAll, titleVisibility: .visible) {
                Button("Mark all done") {
                    let list = store.visibleMails()
                    store.resolveAll(list.map(\.id), message: "\(list.count) marked done")
                }
            }
    }

    private var picker: some View {
        @Bindable var store = store
        return Picker("Mail", selection: $store.mailTab) {
            Text("Need you \(store.filteredCount(.needs))").tag(MailTab.needs)
            Text("FYI \(store.filteredCount(.fyi))").tag(MailTab.fyi)
            Text(store.visibleDrafts.isEmpty ? "Drafts" : "Drafts \(store.visibleDrafts.count)").tag(MailTab.drafts)
            Text("Handled").tag(MailTab.handled)
        }
        .pickerStyle(.segmented)
        .padding(.horizontal, 16)
        .padding(.top, 4)
        .padding(.bottom, 8)
        .onChange(of: store.mailTab) { _, _ in Haptics.selection() }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Button("New message", systemImage: "square.and.pencil") {
                Haptics.tap()
                newMessage = true
            }
        }
        if store.mailTab == .needs || store.mailTab == .fyi {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker("Inbox", selection: Binding(get: { store.inboxFilter }, set: { store.inboxFilter = $0; Haptics.selection() })) {
                        Text("All inboxes").tag(Inbox.Filter?.none)
                        ForEach(store.inbox.groups ?? []) { group in
                            Text(group.name).tag(Inbox.Filter?.some(.group(group.id)))
                        }
                        ForEach(store.inbox.boxes) { box in
                            Text(box.user).tag(Inbox.Filter?.some(.box(box.id)))
                        }
                        if store.inbox.boxes.isEmpty {
                            ForEach(projects, id: \.self) { p in Text(p).tag(Inbox.Filter?.some(.project(p))) }
                        }
                    }
                    if let groups = store.inbox.groups, !store.inbox.boxes.isEmpty {
                        Divider()
                        Button("Create group", systemImage: "folder.badge.plus") {
                            let id = UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "")
                            editingGroup = Inbox.Group(id: id, name: "", accounts: [])
                        }
                        if !groups.isEmpty {
                            Menu("Edit group", systemImage: "folder") {
                                ForEach(groups) { group in
                                    Button(group.name) { editingGroup = group }
                                }
                            }
                        }
                    }
                    if store.mailTab == .fyi {
                        Divider()
                        let newsletters = store.visibleMails().filter { $0.bulk == true }
                        if !newsletters.isEmpty {
                            Button("Newsletters done", systemImage: "newspaper") {
                                store.resolveAll(newsletters.map(\.id), message: newsletters.count == 1 ? "1 newsletter marked done" : "\(newsletters.count) newsletters marked done")
                            }
                        }
                        Button("Mark all done", systemImage: "checkmark.circle") { confirmAll = true }
                    }
                } label: {
                    Image(systemName: store.inboxFilter == nil ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
                }
                .accessibilityLabel("Filter")
            }
        }
    }

    private var projects: [String] {
        let all = Set(store.openMails(store.mailTab == .fyi ? .fyi : .needs).compactMap(\.project))
        return all.sorted { (Self.projectOrder.firstIndex(of: $0) ?? 9, $0) < (Self.projectOrder.firstIndex(of: $1) ?? 9, $1) }
    }

    @ViewBuilder
    private var content: some View {
        if store.mailTab == .handled {
            HandledList()
        } else if store.mailTab == .drafts {
            DraftsList()
        } else {
            let list = store.visibleMails()
            if list.isEmpty {
                EmptyMail(text: store.inbox.name(store.inboxFilter).map { "No \($0) mail here." } ?? (store.mailTab == .fyi ? "Nothing else to read." : "Nothing needs you."))
            } else {
                MailList(list: list)
            }
        }
    }
}

private struct MailList: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    var list: [Mail]

    private var showProject: Bool {
        switch store.inboxFilter {
        case nil, .group: true
        case .project, .box: false
        }
    }

    private static let groups = ["Today", "Yesterday", "This week", "Older"]

    private func group(_ ms: Millis) -> Int {
        let cal = Calendar.current
        let today = cal.startOfDay(for: .now).timeIntervalSince1970 * 1000
        let day: Double = 86_400_000
        if ms >= today { return 0 }
        if ms >= today - day { return 1 }
        if ms >= today - 6 * day { return 2 }
        return 3
    }

    var body: some View {
        let grouped = Dictionary(grouping: list, by: { group($0.receivedAt) })
        let bucket: MailBucket = store.mailTab == .fyi ? .fyi : .needs
        let capped = store.live && store.inboxFilter == nil ? store.mailCount(bucket) - store.openMails(bucket).count : 0

        List {
            if let feed = store.source(.mail) {
                Text("Logios isn't answering: \(feed.message ?? "")").font(.footnote).foregroundStyle(Palette.t2)
                    .listRowBackground(Palette.bg)
            }
            ForEach(0..<4, id: \.self) { g in
                if let mails = grouped[g], !mails.isEmpty {
                    Section {
                        ForEach(mails) { m in
                            NavigationLink(value: Route.mail(m.id)) { MailRow(mail: m, showProject: showProject, hasDraft: store.draft(forMail: m.id) != nil) }
                                .navigationLinkIndicatorVisibility(.hidden)
                                .listRowBackground(Palette.bg)
                                .listRowSeparatorTint(Palette.line)
                                .listRowInsets(EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16))
                                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                    Button { store.resolve(m.id, .archived) } label: { Label("Done", systemImage: "checkmark") }
                                        .tint(Palette.ok)
                                }
                                .swipeActions(edge: .leading, allowsFullSwipe: true) {
                                    Button { store.resolve(m.id, .snoozed) } label: { Label("Waiting", systemImage: "clock") }
                                        .tint(Palette.warn)
                                }
                                .peek(press: .row(EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16)), open: { [store] in store.push(.mail(m.id)) }, actions: { [store, openURL] in
                                    var list = [
                                        PeekAction(title: "Done", icon: "checkmark") { store.resolve(m.id, .archived) },
                                        PeekAction(title: "Waiting on them", icon: "clock") { store.resolve(m.id, .snoozed) },
                                    ]
                                    if m.account != nil {
                                        list.append(PeekAction(title: m.bucket == .needs ? "Move to FYI" : "Move to Need you", icon: "tray") { store.moveMail(m) })
                                    }
                                    if let url = m.url.flatMap(URL.init(string:)) {
                                        list.append(PeekAction(title: "Open in Logios", icon: "arrow.up.forward.app") { openURL(url) })
                                    }
                                    return list
                                }) {
                                    MailPreview(store: store, id: m.id)
                                }
                        }
                    } header: {
                        Text(Self.groups[g]).font(.footnote.weight(.medium)).foregroundStyle(Palette.t3).textCase(nil)
                    }
                }
            }
            if capped > 0 {
                Text("\(capped) older in Logios.")
                    .font(.footnote).foregroundStyle(Palette.t3)
                    .listRowBackground(Palette.bg)
                    .listRowSeparator(.hidden)
            }
        }
        .listStyle(.plain)
        .listSectionSpacing(.compact)
        .scrollContentBackground(.hidden)
        .animation(Motion.smooth, value: list.map(\.id))
    }
}

private struct MailRow: View {
    var mail: Mail
    var showProject: Bool
    /// Logios has a draft for it (Drafts).
    var hasDraft = false

    /// Newsletters pad their preview with invisible characters; drop them.
    static func clean(_ s: String) -> String {
        s.replacingOccurrences(of: "[\u{034F}\u{00AD}\u{200B}-\u{200F}\u{2060}\u{FEFF}\u{2007}\u{00A0}\u{180E}]", with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            SenderAvatar(name: mail.from.isEmpty ? mail.address : mail.from, address: mail.address, square: mail.service == true, size: 40)
                .padding(.top, 2)
            // Mail's separators start under the text, not under the avatar.
            text.alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
        }
    }

    private var text: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(mail.from.isEmpty ? mail.address : mail.from)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.t1)
                    .lineLimit(1)
                Spacer(minLength: 6)
                if showProject, let p = mail.project {
                    Text(p).font(.caption).foregroundStyle(Palette.t3)
                }
                Text(Fmt.mailTime(mail.receivedAt)).font(.caption).monospacedDigit().foregroundStyle(Palette.t3)
            }
            Text(mail.subject.isEmpty ? "(no subject)" : mail.subject)
                .font(.subheadline)
                .foregroundStyle(Palette.t1)
                .lineLimit(1)
            Text(Self.clean(mail.summary))
                .font(.footnote)
                .foregroundStyle(Palette.t3)
                .lineLimit(2)
            if hasDraft || mail.draft != nil || mail.briefState == .loading || mail.drafting == true {
                HStack(spacing: 6) {
                    LogiosMark(size: 11, color: Palette.t2)
                    Text(mail.drafting == true ? "Hermes is writing" : mail.briefState == .loading ? "Hermes is reading" : hasDraft ? "Draft ready to send" : "Reply suggested")
                        .font(.caption).foregroundStyle(Palette.t2)
                }
                .padding(.top, 2)
            }
        }
        .padding(.vertical, 2)
    }
}

private struct HandledList: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let done = store.mails.filter { !$0.isOpen }
        if store.handled.isEmpty && done.isEmpty {
            EmptyMail(text: "Nothing handled yet today.")
        } else {
            List {
                if !done.isEmpty {
                    Section {
                        ForEach(done) { m in
                            HStack(spacing: 12) {
                                Image(systemName: m.state == .snoozed ? "clock" : "checkmark")
                                    .font(.footnote.weight(.semibold)).foregroundStyle(Palette.t3).frame(width: 18)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(m.subject).font(.subheadline).foregroundStyle(Palette.t1).lineLimit(1)
                                    Text("\(m.from) · \(m.state == .snoozed ? "Waiting" : "Done")").font(.footnote).foregroundStyle(Palette.t3)
                                }
                            }
                            .listRowBackground(Palette.bg)
                            .listRowSeparatorTint(Palette.line)
                        }
                    } header: {
                        Text("Closed here").font(.footnote.weight(.medium)).foregroundStyle(Palette.t3).textCase(nil)
                    }
                }
                Section {
                    ForEach(store.handled) { g in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(g.label).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1)
                                Spacer()
                                Text("\(g.count)").font(.subheadline).monospacedDigit().foregroundStyle(Palette.t2)
                            }
                            Text(g.senders.prefix(8).joined(separator: ", ") + (g.senders.count > 8 ? " and more" : ""))
                                .font(.footnote).foregroundStyle(Palette.t3).lineLimit(2)
                        }
                        .padding(.vertical, 4)
                        .listRowBackground(Palette.bg)
                        .listRowSeparatorTint(Palette.line)
                    }
                } header: {
                    Text("Today").font(.footnote.weight(.medium)).foregroundStyle(Palette.t3).textCase(nil)
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
        }
    }
}

/// The ASCII sphere and one line, for an empty list.
struct EmptyMail: View {
    var text: String
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                AsciiMark(rows: 14, fontSize: 8, color: Palette.t4)
                Text(text).font(.subheadline).foregroundStyle(Palette.t3)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 120)
        }
    }
}
