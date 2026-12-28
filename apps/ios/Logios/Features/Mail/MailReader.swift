import SwiftUI

/// One conversation, read the way Mail reads it: the message on the page,
/// earlier messages folded above it, Hermes's brief under the subject, the
/// actions in the bottom bar and the reply in a compose sheet. The arrows walk
/// the list; Done moves on to the next mail.
struct MailReader: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    var id: String

    /// The mail on screen: the pushed one until the arrows or Done move along.
    @State private var current: String?
    @State private var composing: ComposeTarget?

    private var shownId: String { current ?? id }

    var body: some View {
        Group {
            if let mail = store.mail(shownId) {
                ScrollView {
                    MailPage(mail: mail) { compose(mail) }
                        .id(mail.id)
                        .transition(.opacity.combined(with: .offset(y: 10)))
                }
                .scrollDismissesKeyboard(.interactively)
                .scrollEdgeEffectStyle(.soft, for: .all)
                // Again once the board is reached: opened on a cold launch (a
                // notification tap), the cached snapshot is up before the board is.
                .task(id: "\(mail.id) \(store.live)") { await store.loadMail(mail.id) }
                .toolbar { toolbar(mail) }
                .sheet(item: $composing, onDismiss: { tidyDraft(mail.id) }) { target in
                    MailComposer(target: target)
                }
            } else if store.awaitingMail == shownId {
                Spinner().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                EmptyMail(text: store.offline ?? "This conversation is closed.")
            }
        }
        // A notification opened another mail on this reader: show that one, not the one walked to.
        .onChange(of: id) { _, _ in current = nil }
        .background(Palette.bg)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .onAppear { Push.askOnce() }
    }

    // MARK: Moving through the list

    /// The open mails the list shows, so the arrows walk them in its order.
    /// Empty when the mail came from somewhere else, like Home's briefing.
    private var list: [String] {
        let ids = store.visibleMails().map(\.id)
        return ids.contains(shownId) ? ids : []
    }

    private func neighbor(_ step: Int) -> String? {
        let l = list
        guard let i = l.firstIndex(of: shownId), l.indices.contains(i + step) else { return nil }
        return l[i + step]
    }

    private func go(_ step: Int) {
        guard let next = neighbor(step) else { return }
        Haptics.selection()
        withAnimation(Motion.smooth) { current = next }
    }

    /// Done or Waiting, then on to the next mail the way Mail does after archiving.
    private func close(_ mail: Mail, _ state: MailState) {
        if let next = neighbor(1) ?? neighbor(-1) {
            withAnimation(Motion.smooth) { current = next }
            store.resolve(mail.id, state, pop: false)
        } else {
            store.resolve(mail.id, state, pop: false)
            store.pop(mail: id)
        }
    }

    /// The reply in Logios if there is one, else the one being written here.
    private func compose(_ mail: Mail) {
        composing = store.draft(forMail: mail.id).map { .draft($0.id) } ?? .reply(mail.id)
    }

    /// A reply he opened and left empty isn't a draft.
    private func tidyDraft(_ id: String) {
        guard let m = store.mail(id), m.drafting != true,
              (m.draft ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        store.discardDraft(id)
    }

    // MARK: Bars

    @ToolbarContentBuilder
    private func toolbar(_ mail: Mail) -> some ToolbarContent {
        if !list.isEmpty {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Newer", systemImage: "chevron.up") { go(-1) }
                    .disabled(neighbor(-1) == nil)
                Button("Older", systemImage: "chevron.down") { go(1) }
                    .disabled(neighbor(1) == nil)
            }
        }
        ToolbarItemGroup(placement: .bottomBar) {
            if mail.isOpen {
                Button("Done", systemImage: "checkmark") { close(mail, .archived) }
                Button("Waiting on them", systemImage: "clock") { close(mail, .snoozed) }
            }
            reply(mail)
        }
        if let url = mail.url.flatMap(URL.init(string:)) {
            ToolbarSpacer(.flexible, placement: .bottomBar)
            ToolbarItem(placement: .bottomBar) {
                Button("Open in Logios", systemImage: "arrow.up.forward.app") { openURL(url) }
            }
        }
    }

    /// Reply opens the draft if there is one, otherwise asks who writes it.
    @ViewBuilder
    private func reply(_ mail: Mail) -> some View {
        if store.draft(forMail: mail.id) != nil || mail.draft != nil || mail.drafting == true {
            Button("Reply", systemImage: "arrowshape.turn.up.left") {
                Haptics.tap()
                compose(mail)
            }
        } else {
            Menu {
                Button {
                    Task { await store.draftWithHermes(mail.id) }
                    composing = .reply(mail.id)
                } label: {
                    Label { Text("Draft with Hermes") } icon: { Image(uiImage: LogiosMark.menuImage) }
                }
                Button("Write", systemImage: "pencil.line") {
                    store.updateDraft(mail.id, "")
                    composing = .reply(mail.id)
                }
            } label: {
                Label("Reply", systemImage: "arrowshape.turn.up.left")
            }
        }
    }
}

extension LogiosMark {
    /// The mark as a template image, for menus that only take images.
    @MainActor static let menuImage: UIImage = {
        let r = ImageRenderer(content: LogiosMark(size: 18, color: .white))
        r.scale = 3
        return (r.uiImage ?? UIImage()).withRenderingMode(.alwaysTemplate)
    }()
}

// MARK: - Page

/// The conversation on the black page. Messages before the one that needs
/// him fold to two lines; that one opens with its subject and Hermes's brief.
private struct MailPage: View {
    @Environment(AppStore.self) private var store
    var mail: Mail
    var compose: () -> Void

    @State private var open: Set<String> = []
    @State private var unfolded = false

    private var offlineSummary: Bool {
        mail.loaded != true && !store.live && store.offline != nil
    }

    private var thread: [MailMessage] {
        if mail.loaded == true, let m = mail.messages, !m.isEmpty { return m }
        if mail.loaded == true || offlineSummary || store.failedLoads.contains(mail.id) {
            return [MailMessage(id: "\(mail.id)-body", kind: .incoming, sender: mail.from, at: mail.receivedAt, text: mail.body ?? mail.summary)]
        }
        return []
    }

    var body: some View {
        let messages = thread
        let key = messages.lastIndex(where: { $0.kind == .incoming }) ?? max(0, messages.count - 1)
        let folded = key >= 3 && !unfolded

        VStack(alignment: .leading, spacing: 0) {
            if let box = mail.mailbox ?? mail.project {
                Label(box, systemImage: "tray")
                    .labelStyle(PeekLabel())
                    .font(.footnote)
                    .foregroundStyle(Palette.t3)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 10)
            }

            if !messages.isEmpty && key > 0 {
                if folded {
                    earlier(key)
                    Hairline()
                }
                ForEach(Array(messages[..<key].enumerated()), id: \.element.id) { _, m in
                    if !folded {
                        earlierMessage(m)
                        Hairline()
                    }
                }
            }

            keyMessage(messages.isEmpty ? nil : messages[key])
                .padding(.top, key > 0 ? 18 : 0)

            if messages.count > key + 1 {
                ForEach(messages[(key + 1)...]) { m in
                    Hairline().padding(.top, 22)
                    MessageBlock(message: m, mail: mail).padding(.top, 18)
                }
            }

            if store.draft(forMail: mail.id) != nil || (mail.draft.map { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? false) || mail.drafting == true {
                DraftCard(mail: mail, open: compose)
                    .padding(.horizontal, 16)
                    .padding(.top, 28)
                    .transition(.opacity.combined(with: .offset(y: 6)))
            }
        }
        .padding(.top, 4)
        .padding(.bottom, 40)
        .animation(Motion.smooth, value: mail.loaded)
        .animation(Motion.smooth, value: mail.drafting)
    }

    /// The message that needs him: header, subject, Hermes, then the text.
    private func keyMessage(_ m: MailMessage?) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if let m {
                MessageHeader(message: m, mail: mail)
            } else {
                MessageHeader(message: MailMessage(id: mail.id, kind: .incoming, sender: mail.from, at: mail.receivedAt, text: ""), mail: mail)
            }
            Text(mail.subject.isEmpty ? "(no subject)" : mail.subject)
                .font(.title2.weight(.bold))
                .foregroundStyle(Palette.t1)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
                .padding(.top, 16)
            LiveBrief(mail: mail).padding(.top, 16)
            Group {
                if let m {
                    if offlineSummary || store.failedLoads.contains(mail.id) {
                        HStack {
                            Text(offlineSummary ? "Offline. Showing the saved summary." : "Logios didn't send the conversation.")
                                .font(.subheadline).foregroundStyle(Palette.t3)
                            Spacer()
                            LButton(kind: .ghost) { Task { await store.retryLoad(mail.id) } } label: { Text("Try again") }
                        }
                        .padding(.bottom, 10)
                    }
                    MessageBody(message: m)
                        .transition(.opacity)
                } else {
                    BodySkeleton()
                }
            }
            .padding(.top, 20)
        }
        .padding(.horizontal, 16)
    }

    private func earlier(_ count: Int) -> some View {
        Button {
            Haptics.tap()
            withAnimation(Motion.smooth) { unfolded = true }
        } label: {
            HStack(spacing: 10) {
                Text(count == 1 ? "1 earlier message" : "\(count) earlier messages")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Palette.t2)
                Spacer()
                Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(Palette.t3)
            }
            .padding(.horizontal, 16)
            .frame(height: 50)
        }
        .buttonStyle(RowStyle())
    }

    /// Folded to sender and two lines; a tap opens it in place.
    @ViewBuilder
    private func earlierMessage(_ m: MailMessage) -> some View {
        let isOpen = open.contains(m.id)
        let toggle = {
            Haptics.tap()
            withAnimation(Motion.smooth) {
                if isOpen { open.remove(m.id) } else { open.insert(m.id) }
            }
        }
        if isOpen {
            MessageBlock(message: m, mail: mail, tapHeader: toggle)
                .padding(.vertical, 18)
        } else {
            Button(action: toggle) {
                HStack(alignment: .top, spacing: 12) {
                    MessageAvatar(message: m, mail: mail, size: 32)
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(MessageHeader.name(m, mail))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(m.kind == .note ? Palette.t3 : Palette.t1)
                                .lineLimit(1)
                            Spacer(minLength: 6)
                            Text(Fmt.mailTime(m.at)).font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
                        }
                        Text(QuoteSplit(m.text).preview)
                            .font(.subheadline)
                            .foregroundStyle(Palette.t3)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
            }
            .buttonStyle(RowStyle())
        }
    }
}

/// A full-width hairline between messages.
struct Hairline: View {
    @Environment(\.displayScale) private var scale
    var body: some View {
        Rectangle().fill(Palette.line2).frame(height: 1 / scale).frame(maxWidth: .infinity)
    }
}

// MARK: - Message

/// A message other than the key one: its header and its text.
private struct MessageBlock: View {
    var message: MailMessage
    var mail: Mail
    var tapHeader: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let tapHeader {
                Button(action: tapHeader) { MessageHeader(message: message, mail: mail).contentShape(Rectangle()) }
                    .buttonStyle(.plain)
            } else {
                MessageHeader(message: message, mail: mail)
            }
            MessageBody(message: message)
        }
        .padding(.horizontal, 16)
    }
}

/// Avatar, who, when, and the address underneath, like Mail's message header.
private struct MessageHeader: View {
    var message: MailMessage
    var mail: Mail

    static func name(_ m: MailMessage, _ mail: Mail) -> String {
        switch m.kind {
        case .outgoing: "You"
        case .note: (m.sender.isEmpty ? "Note" : "\(m.sender) · Note")
        case .incoming: m.sender.isEmpty ? (mail.from.isEmpty ? mail.address : mail.from) : m.sender
        }
    }

    private var detail: String? {
        switch message.kind {
        case .outgoing: "To \(mail.address)"
        case .note: nil
        case .incoming: message.sender.isEmpty || message.sender == mail.from ? mail.address : nil
        }
    }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            MessageAvatar(message: message, mail: mail, size: 42)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(Self.name(message, mail))
                        .font(.headline)
                        .foregroundStyle(message.kind == .note ? Palette.t3 : Palette.t1)
                        .lineLimit(1)
                    Spacer(minLength: 8)
                    Text(Fmt.readerTime(message.at))
                        .font(.subheadline)
                        .monospacedDigit()
                        .foregroundStyle(Palette.t3)
                }
                if let detail {
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(Palette.t3)
                        .lineLimit(1)
                        .textSelection(.enabled)
                }
            }
        }
    }
}

private struct MessageAvatar: View {
    var message: MailMessage
    var mail: Mail
    var size: CGFloat

    var body: some View {
        switch message.kind {
        case .outgoing:
            Text("You").font(.system(size: size * 0.32, weight: .semibold)).foregroundStyle(.black)
                .frame(width: size, height: size).background(.white, in: Circle())
        case .note:
            Circle().strokeBorder(Palette.line2, style: StrokeStyle(lineWidth: 1, dash: [2, 2])).frame(width: size, height: size)
        case .incoming:
            let name = MessageHeader.name(message, mail)
            let fromSender = message.sender.isEmpty || message.sender == mail.from
            SenderAvatar(name: name, address: fromSender ? mail.address : nil, square: mail.service == true && fromSender, size: size)
        }
    }
}

/// The text as written, links live, the quoted tail behind Mail's ellipsis.
private struct MessageBody: View {
    var message: MailMessage
    @State private var showQuoted = false

    var body: some View {
        if let html = message.html, !html.isEmpty {
            MailHTMLView(html: html)
                .padding(.horizontal, -16)
        } else {
            text
        }
    }

    private var text: some View {
        let parts = QuoteSplit(message.text)
        return VStack(alignment: .leading, spacing: 14) {
            Text(Self.linked(parts.main.isEmpty ? " " : Self.unwrap(parts.main)))
                .font(.body)
                .lineSpacing(4)
                .foregroundStyle(message.kind == .note ? Palette.t3 : Palette.t1)
                .tint(Palette.t1)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            if let quoted = parts.quoted {
                Button {
                    Haptics.tap()
                    withAnimation(Motion.smooth) { showQuoted.toggle() }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.footnote.weight(.bold))
                        .foregroundStyle(Palette.t2)
                        .frame(width: 44, height: 24)
                        .background(showQuoted ? Palette.fill2 : Palette.fill, in: Capsule())
                        .contentShape(Rectangle().inset(by: -10))
                }
                .buttonStyle(PressStyle())
                .accessibilityLabel(showQuoted ? "Hide quoted text" : "Show quoted text")
                if showQuoted {
                    Text(Self.linked(quoted))
                        .font(.subheadline)
                        .lineSpacing(3)
                        .foregroundStyle(Palette.t3)
                        .tint(Palette.t2)
                        .padding(.leading, 12)
                        .overlay(alignment: .leading) { Capsule().fill(Palette.line2).frame(width: 2) }
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .transition(.opacity)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Hard-wrapped lines: a line that carries on in lowercase belongs to the one above.
    static func unwrap(_ text: String) -> String {
        text.replacingOccurrences(of: #"(?<=[\p{L},;])[ \t]*\n(?=\p{Ll})"#, with: " ", options: .regularExpression)
    }

    private static let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)

    /// Plain mail text with its web links and addresses tappable and underlined.
    static func linked(_ text: String) -> AttributedString {
        var out = AttributedString(text)
        guard let detector else { return out }
        for match in detector.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let url = match.url, let r = Range(match.range, in: text), let ar = Range(r, in: out) else { continue }
            out[ar].link = url
            out[ar].underlineStyle = .single
        }
        return out
    }
}

/// The reply waiting under the conversation: the draft in Logios, or the one
/// Hermes suggested or he started here. A tap opens it.
private struct DraftCard: View {
    @Environment(AppStore.self) private var store
    var mail: Mail
    var open: () -> Void

    var body: some View {
        let tif = store.draft(forMail: mail.id)
        let reviewed = tif.map(store.review)
        let drafting = tif.map { store.revisingDrafts.contains($0.id) } ?? (mail.drafting == true)
        let text = (tif.map(store.draftText) ?? mail.draft ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

        Button(action: { Haptics.tap(); open() }) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    if drafting {
                        Spinner(size: 11)
                    } else if tif?.byHermes == true {
                        LogiosMark(size: 13, color: Palette.t2)
                    } else {
                        Image(systemName: "arrowshape.turn.up.left").font(.footnote.weight(.semibold)).foregroundStyle(Palette.t2)
                    }
                    Text(drafting ? (text.isEmpty ? "Hermes is writing" : "Hermes is rewriting") : tif == nil ? "Suggested reply" : "Draft")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Palette.t1)
                    Spacer(minLength: 8)
                    if let tif, !drafting {
                        Text(Fmt.mailTime(tif.at)).font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
                    }
                }
                if !text.isEmpty {
                    Text(text)
                        .font(.subheadline)
                        .lineSpacing(2)
                        .foregroundStyle(Palette.t2)
                        .lineLimit(4)
                        .multilineTextAlignment(.leading)
                        .opacity(drafting ? 0.5 : 1)
                }
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        }
        .buttonStyle(PressStyle(scale: 0.98))
        .contextMenu {
            if let reviewed {
                if !reviewed.draft.needsMac && !drafting && store.conflictingEdit(reviewed.draft) == nil {
                    Button("Send", systemImage: "arrow.up.circle") { Task { await store.act(on: reviewed, .send) } }
                    Button("Delete draft", systemImage: "trash", role: .destructive) { Task { await store.act(on: reviewed, .delete) } }
                }
            } else {
                Button("Discard", systemImage: "trash", role: .destructive) {
                    withAnimation(Motion.smooth) { store.discardDraft(mail.id) }
                }
            }
        }
    }
}

// MARK: - Brief

/// Hermes hasn't read live mail until asked (it spends his subscription);
/// then it reads for 10 to 60 seconds while the rest stays usable.
struct LiveBrief: View {
    @Environment(AppStore.self) private var store
    var mail: Mail

    var body: some View {
        let state = mail.briefState ?? .idle
        let points = mail.points.isEmpty ? (mail.summary.isEmpty ? [] : [mail.summary]) : mail.points
        Group {
            switch state {
            case .ready:
                if points.isEmpty {
                    Card {
                        HStack(spacing: 12) {
                            LogiosMark(size: 16)
                            Text("Hermes had nothing to add.").font(.subheadline).foregroundStyle(Palette.t2)
                        }
                    }
                } else {
                    BriefPoints(points: points)
                }
            case .loading:
                Reading(started: store.briefStartedAt[mail.id] ?? .now)
            case .error:
                Card {
                    HStack(spacing: 12) {
                        LogiosMark(size: 16).opacity(0.4)
                        Text("Hermes couldn't read this.").font(.subheadline).foregroundStyle(Palette.t2)
                        Spacer()
                        LButton(kind: .soft) { Task { await store.requestBrief(mail.id) } } label: { Text("Try again") }
                    }
                }
            case .idle:
                Button {
                    Task { await store.requestBrief(mail.id) }
                } label: {
                    HStack(spacing: 12) {
                        LogiosMark(size: 16).opacity(0.7)
                        Text("Ask Hermes to read this").font(.subheadline.weight(.medium)).foregroundStyle(Palette.t2)
                        Spacer()
                    }
                    .padding(.horizontal, 18)
                    .frame(height: 54)
                    .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
                }
                .buttonStyle(PressStyle(scale: 0.98))
            }
        }
        .animation(Motion.smooth, value: state)
    }
}

struct BriefPoints: View {
    var points: [String]
    @State private var shown = false

    var body: some View {
        Card {
            HStack(alignment: .top, spacing: 13) {
                LogiosMark(size: 16).padding(.top, 3)
                VStack(alignment: .leading, spacing: 9) {
                    ForEach(Array(points.enumerated()), id: \.offset) { i, p in
                        Text(p)
                            .font(.callout)
                            .foregroundStyle(i == 0 ? Palette.t1 : Palette.t2)
                            .fixedSize(horizontal: false, vertical: true)
                            .textSelection(.enabled)
                            .opacity(shown ? 1 : 0)
                            .offset(x: shown ? 0 : -4)
                            .animation(.easeOut(duration: 0.26).delay(0.06 + Double(i) * 0.04), value: shown)
                    }
                }
            }
        }
        .onAppear { shown = true }
    }
}

private struct Reading: View {
    var started: Date
    @State private var breathe = false

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            let secs = max(0, Int(ctx.date.timeIntervalSince(started)))
            HStack(spacing: 12) {
                LogiosMark(size: 16)
                    .opacity(breathe ? 1 : 0.45)
                    .scaleEffect(breathe ? 1 : 0.92)
                Text(secs < 45 ? "Hermes is reading the conversation" : "Still reading, long threads take a while")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Palette.t2)
                    .lineLimit(1)
                Spacer(minLength: 6)
                Text(secs < 60 ? "\(secs)s" : "\(secs / 60)m \(String(format: "%02d", secs % 60))s")
                    .font(.footnote).monospacedDigit().foregroundStyle(Palette.t4)
            }
            .padding(.horizontal, 18)
            .frame(height: 54)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { breathe = true }
        }
        .accessibilityLabel("Hermes is reading the conversation")
    }
}

/// Splits a plain-text message into what was written and the quoted tail.
struct QuoteSplit {
    var main: String
    var quoted: String?

    init(_ text: String) {
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        let headers = [#"^\s*On\b.*\bwrote:\s*$"#, #"^\s*Op\b.*\bschreef\b.*:\s*$"#, #"^\s*-{2,}\s*(Original Message|Oorspronkelijk bericht|Forwarded message)\s*-{2,}\s*$"#, #"^\s*_{8,}\s*$"#]
        func isHeader(_ s: String) -> Bool { headers.contains { s.range(of: $0, options: [.regularExpression, .caseInsensitive]) != nil } }
        var cut = -1
        for (i, line) in lines.enumerated() {
            if isHeader(line) { cut = i; break }
            if i + 1 < lines.count, line.range(of: #"^\s*On\b"#, options: [.regularExpression, .caseInsensitive]) != nil, isHeader(line + " " + lines[i + 1]) { cut = i; break }
            if line.range(of: #"^\s*>"#, options: .regularExpression) != nil,
               lines[i...].allSatisfy({ $0.trimmingCharacters(in: .whitespaces).isEmpty || $0.range(of: #"^\s*>"#, options: .regularExpression) != nil }) {
                cut = i; break
            }
        }
        let trimmed = QuoteSplit.tidy(text)
        guard cut >= 0 else { main = trimmed; quoted = nil; return }
        let m = QuoteSplit.tidy(lines[..<cut].joined(separator: "\n"))
        let q = lines[cut...].joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        if m.isEmpty || q.components(separatedBy: "\n").count < 2 { main = trimmed; quoted = nil } else { main = m; quoted = q }
    }

    /// Mail bodies from Logios carry runs of blank lines; keep at most one.
    static func tidy(_ s: String) -> String {
        s.replacingOccurrences(of: "\r", with: "")
            .replacingOccurrences(of: #"[^\S\n]+\n"#, with: "\n", options: .regularExpression)
            .replacingOccurrences(of: #"\n{3,}"#, with: "\n\n", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var preview: String { main.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression) }
}

/// Lines where the text will be, while Logios sends the conversation.
struct BodySkeleton: View {
    @State private var pulse = false
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach([0.94, 0.82, 0.88, 0.9, 0.5], id: \.self) { w in
                GeometryReader { g in
                    RoundedRectangle(cornerRadius: 4).fill(Palette.fill).frame(width: g.size.width * w, height: 12)
                }
                .frame(height: 12)
            }
        }
        .opacity(pulse ? 1 : 0.5)
        .onAppear { withAnimation(.easeInOut(duration: 1.4).repeatForever()) { pulse = true } }
        .accessibilityLabel("Loading the conversation")
    }
}

#if DEBUG
extension AppStore {
    /// `logios://mailthread`: a made-up four-message conversation, to check the
    /// thread layout when the live inbox has none. Gone at the next refresh.
    func openSampleThread() {
        let now = Millis.now
        let h: Millis = 3_600_000
        let id = "sample-thread"
        let messages = [
            MailMessage(id: "s1", kind: .incoming, sender: "Marit de Vries", at: now - 50 * h, text: "Hi Sam,\n\nWe'd love to feature Atlas in our December roundup of focus apps. Could you send two screenshots and a short line about what makes it different?\n\nBest,\nMarit"),
            MailMessage(id: "s2", kind: .outgoing, sender: "Sam", at: now - 30 * h, text: "Hi Marit,\n\nThat sounds great, thank you. Screenshots are attached. Atlas plans your day around your energy, not just your calendar.\n\nSam\n\nOn Tue, Marit de Vries wrote:\n> Hi Sam,\n> We'd love to feature Atlas"),
            MailMessage(id: "s3", kind: .incoming, sender: "Marit de Vries", at: now - 26 * h, text: "Perfect, thanks! One more thing: is there a promo code we can share with readers?"),
            MailMessage(id: "s4", kind: .incoming, sender: "Marit de Vries", at: now - 2 * h, text: "Hi Sam,\n\nJust checking in on the promo code. We close the roundup on Friday at 12:00, so anything before then works. The draft is here: https://example.com/roundup\n\nThanks again,\nMarit\n\nOn Wed, Sam wrote:\n> Hi Marit,\n> That sounds great, thank you.\n> Screenshots are attached."),
        ]
        let mail = Mail(id: id, from: "Marit de Vries", address: "marit@example.org", service: false, subject: "Atlas in our December roundup", receivedAt: now - 2 * h, summary: "Asks for a promo code before Friday 12:00.", brief: nil, body: nil, draft: nil, tag: nil, bucket: .needs, state: .open, mailbox: "Atlas - Sam", project: "Atlas", url: nil, count: 4, bulk: nil, messages: messages, loaded: true, briefState: nil, draftSaved: nil, drafting: nil)
        mails.removeAll { $0.id == id }
        mails.insert(mail, at: 0)
        tab = .mail
        mailPath = [.mail(id)]
    }
}
#endif
