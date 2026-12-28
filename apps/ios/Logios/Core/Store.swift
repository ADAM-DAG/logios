import Foundation
import Observation
import SwiftUI
import WidgetKit

enum AppTab: Hashable { case home, mail, code, machines, hermes }
enum MailTab: String, Hashable, CaseIterable { case needs, fyi, drafts, handled }
enum DigestState { case idle, loading, error }

struct ChatMessage: Codable, Identifiable, Hashable {
    enum Role: String, Codable { case me, hermes }
    var id: String = UUID().uuidString
    var role: Role
    var text: String
    var at: Date = .now
    var streaming: Bool = false
    var activity: String?
    var error: Bool = false
    /// The model that answered, when he picked one ("Opus 5.5").
    var model: String?
    /// The board's name for this reply, so it can be picked up again after the app was away.
    var runId: String?
    /// Steps Hermes has taken (commands, searches) while writing.
    var steps: Int?
    var tool: String?
    /// Photos he sent with it, as small base64 JPEGs.
    var images: [String]?
    /// Sent while Hermes was still answering; goes out when that reply ends.
    var queued: Bool?
    var queuedModel: String?
    var mail: ChatMail?
}

/// One conversation with Hermes. `session` is the board's name for it; nil is
/// the shared one the web board's chat dock uses (chats from before there were several).
struct ChatThread: Codable, Identifiable, Hashable {
    var id: String = UUID().uuidString
    var session: String?
    var messages: [ChatMessage] = []

    var title: String { messages.first(where: { $0.role == .me })?.text ?? "New chat" }
    var at: Date { messages.last?.at ?? .now }
}

/// Which chat message to scroll to; a new one each time, so the same message can be asked for again.
struct ChatFocus: Equatable {
    var id: String
    var token = UUID()
}

struct Toast: Identifiable {
    var id = UUID()
    var message: String
    var undo: (() -> Void)?
    var link: (label: String, url: URL)?
}

/// The single store: everything the app shows and every action it takes.
/// Mirrors the web board's Zustand store (`src/lib/store.ts`).
@MainActor @Observable
final class AppStore {
    let api = API()
    private var scope: String { api.pairing.scope }
    private var archive: ChatArchive { ChatArchive(scope: scope) }
    @ObservationIgnored private var lastWidgetEntry: StatusEntry?

    // Snapshot
    var mails: [Mail] = []
    /// Drafts waiting in Logios, Hermes's and his own.
    var drafts: [MailDraft] = []
    var handled: [HandledGroup] = []
    var mailCounts: MailCounts?
    var threads: [CodeThread] = []
    var settledTotal = 0
    var startedToday = 0
    var usage: [UsageDay] = []
    var projects: [ProjectUsage] = []
    var machines: [Machine] = []
    var subscriptions: [Subscription] = []
    var digest: Digest?
    var sources: [String: SourceState] = [:]
    var generatedAt: Millis = 0

    /// The server has answered at least once this launch.
    var live = false
    /// There is something to show (cached or live).
    var hasData = false
    /// The last refresh failed: usually the phone is off the tailnet.
    var offline: String?

    // UI
    var tab: AppTab = .home {
        didSet { if oldValue != tab && oldValue != .hermes { tabBeforeHermes = oldValue } }
    }
    /// Where Hermes's back button returns to; Hermes hides the tab bar.
    var tabBeforeHermes: AppTab = .home
    var mailTab: MailTab = .needs
    var codeSection: CodeSection = .threads
    var inbox = Inbox(boxes: [])
    var inboxFilter: Inbox.Filter?
    private var movingMail: Set<String> = []

    var homePath: [Route] = []
    var mailPath: [Route] = []
    var codePath: [Route] = []
    var machinesPath: [Route] = []
    var digestState: DigestState = .idle
    var toast: Toast?
    /// Photos waiting in the composer.
    var chatAttachments: [ChatAttachment] = []
    var showWidgetGallery = false
    var showEyeGallery = false
    /// Opened from a notification before the snapshot had that mail.
    var awaitingMail: String?
    /// Mails opened from a notification that the snapshot doesn't have yet,
    /// loaded by id. Kept on screen, out of the lists, until the snapshot has them.
    @ObservationIgnored private var standIns: [String: Mail] = [:]
    /// The chat message to bring into view: a reply or a scheduled message a notification opened.
    var chatFocus: ChatFocus?
    /// A notification's message that hasn't reached the snapshot's feed yet.
    @ObservationIgnored private var pendingFeed: String?

    // Drafts
    /// Each unsaved edit belongs to one exact revision, even after a refresh.
    var draftEdits: [String: DraftReview] = [:]
    /// Drafts Hermes is rewriting.
    var revisingDrafts: Set<String> = []
    /// Drafts on their way out (sending or deleted), during the undo window and until Logios answers.
    var leavingDrafts: [String: DraftExit] = [:]
    /// Whether Logios trusts this phone's key to send. nil until the board has said.
    var draftKeyTrusted: Bool?
    /// The composer opened from outside a reader (Drafts, a link from Hermes).
    var composing: ComposeTarget?
    /// What became of drafts that are no longer drafts, for the cards in the chat.
    var draftFates: [String: DraftFate] = [:]
    /// Drafts sent or deleted here, kept out of a snapshot that is older than that.
    @ObservationIgnored var goneDrafts: [String: Date] = [:]
    @ObservationIgnored var draftWork: [String: Task<Void, Never>] = [:]
    /// Drafts fetched one by one for the chat, kept when a list older than that comes in.
    @ObservationIgnored var fetchedDrafts: [String: Date] = [:]
    @ObservationIgnored var lastKeyCheck = Date.distantPast

    // Hermes chat: the open one, and the ones before it.
    var chat: [ChatMessage] = []
    var chatThread = ChatThread()
    var pastChats: [ChatThread] = []
    var chatDraft = ""

    /// Models the chat can use, and his pick. Remembered between launches.
    var loadingModels = false
    var chatModels: ChatModels?
    var chatModel: String? {
        didSet { UserDefaults.standard.set(chatModel, forKey: "chatModel." + scope) }
    }
    var chatEffort: String? {
        didSet { UserDefaults.standard.set(chatEffort, forKey: "chatEffort." + scope) }
    }

    /// Mails closed here that Logios may not have applied yet. Kept out of
    /// every list, the briefing and the widget until the server agrees.
    var closed: [String: Date] = Shared.closedMails() {
        didSet {
            Shared.saveClosedMails(closed, pairing: api.pairing)
            WidgetCenter.shared.reloadTimelines(ofKind: "LogiosStatus")
        }
    }
    private let mailLoads = MailDetailLoads()
    @ObservationIgnored private var digestPending = false
    @ObservationIgnored private var refreshing = false
    @ObservationIgnored private var toastTask: Task<Void, Never>?
    /// One listener per reply still being written, whichever chat it is in.
    @ObservationIgnored private var follows: [String: (token: UUID, task: Task<Void, Never>)] = [:]
    @ObservationIgnored private var lastChatSave = Date.distantPast
    @ObservationIgnored var briefStartedAt: [String: Date] = [:]

    /// Hermes's widgets on Home.
    let widgets = WidgetBoard()

    init() {
        widgets.store = self
        chatModel = UserDefaults.standard.string(forKey: "chatModel." + scope)
        chatEffort = UserDefaults.standard.string(forKey: "chatEffort." + scope)
        let saved = archive.load()
        chatThread = saved.current
        chat = saved.current.messages
        pastChats = saved.past
        if let cached = Shared.cachedSnapshot() {
            apply(cached, live: false)
        }
    }

    func disconnect() {
        mailLoads.cancelAll()
        queuedPhotos.removeAll()
        pendingComposers.removeAll()
        chatAttachments = []
        chatDraft = ""
        for work in draftWork.values { work.cancel() }
        for follow in follows.values { follow.task.cancel() }
        widgets.disconnect()
        toastTask?.cancel()
    }

    // MARK: - Sync

    func source(_ id: SourceID) -> SourceState? {
        guard live, let s = sources[id.rawValue], !s.ok else { return nil }
        return s
    }

    var needsPairing = false

    @discardableResult
    func refresh() async -> Bool {
        if refreshing { return live }
        refreshing = true
        defer { refreshing = false }
        do {
            let snap = try await api.snapshot()
            guard !Task.isCancelled, api.pairing.current else { return false }
            Shared.saveSnapshot(snap, pairing: api.pairing)
            apply(snap, live: true)
            offline = nil
            let entry = StatusEntry(snap, stale: false)
            if lastWidgetEntry?.needs != entry.needs || lastWidgetEntry?.top != entry.top ||
                lastWidgetEntry?.subs != entry.subs || lastWidgetEntry?.running != entry.running {
                lastWidgetEntry = entry
                WidgetCenter.shared.reloadTimelines(ofKind: "LogiosStatus")
            }
            return true
        } catch {
            if (error as? URLError)?.code == .userAuthenticationRequired { needsPairing = true }
            offline = (error as? URLError).map { e in
                switch e.code {
                case .notConnectedToInternet, .cannotFindHost, .cannotConnectToHost, .timedOut, .dnsLookupFailed, .networkConnectionLost:
                    "Can't reach your server. Is Tailscale on?"
                default: "The server didn't answer."
                }
            } ?? "The server didn't answer."
            return false
        }
    }

    private func apply(_ snap: Snapshot, live isLive: Bool) {
        let now = Date()
        let fresh = closed.filter { now.timeIntervalSince($0.value) < Shared.closedGrace }
        if fresh.count != closed.count { closed = fresh }
        // Keep what he has open or typed; take everything else from the server.
        let local = Dictionary(mails.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        mails = snap.mails.filter { closed[$0.id] == nil }.map { m in
            guard live, let mine = local[m.id] else { return m }
            var n = m
            n.brief = (mine.brief?.isEmpty == false) ? mine.brief : m.brief
            n.briefState = mine.briefState ?? m.briefState
            if mine.briefState == .ready { n.summary = mine.summary }
            n.draft = mine.draft ?? m.draft
            n.draftSaved = mine.draftSaved
            n.drafting = mine.drafting
            n.messages = mine.messages
            n.loaded = mine.loaded
            if let b = mine.body, !b.isEmpty { n.body = b }
            return n
        }
        // A mail opened from a notification stays until the snapshot has it.
        let snapIds = Set(mails.map(\.id))
        for id in standIns.keys where snapIds.contains(id) || closed[id] != nil { standIns[id] = nil }
        mails += standIns.keys.sorted().compactMap { local[$0] ?? standIns[$0] }
        handled = snap.handled
        mailCounts = snap.mailCounts
        threads = snap.threads
        settledTotal = snap.settledTotal ?? 0
        startedToday = snap.startedToday ?? 0
        usage = snap.usage.sorted { $0.date < $1.date }
        projects = snap.projects
        machines = snap.machines
        subscriptions = snap.subscriptions
        digest = snap.digest
        sources = snap.sources ?? [:]
        generatedAt = snap.generatedAt
        if isLive {
            digestState = (snap.digestRunning == true || digestPending) ? .loading : (digestState == .error ? .error : .idle)
            live = true
        }
        hasData = true
        if let feed = snap.feed { mergeFeed(feed) }
        if let d = snap.drafts { applyDrafts(d) }
        // Until Logios trusts this phone, ask again now and then (he may have just trusted it).
        if isLive && draftKeyTrusted != true && Date().timeIntervalSince(lastKeyCheck) > 60 {
            lastKeyCheck = .now
            Task { await registerDraftKey() }
        }
    }

    // MARK: - Derived

    func openMails(_ bucket: MailBucket) -> [Mail] { listed.filter { $0.isOpen && $0.bucket == bucket } }

    /// The mails the lists and counts use: not the ones only opened from a notification.
    private var listed: [Mail] { standIns.isEmpty ? mails : mails.filter { standIns[$0.id] == nil } }

    /// How many open mails a bucket really has (the lists are capped; Logios has the totals).
    func mailCount(_ bucket: MailBucket) -> Int {
        let inBucket = listed.filter { $0.bucket == bucket }
        let open = inBucket.filter(\.isOpen).count
        guard let counts = mailCounts else { return open }
        let total = bucket == .needs ? counts.needs : counts.fyi
        return max(open, total - (inBucket.count - open))
    }

    var openThreads: [CodeThread] { threads.filter { !$0.settled } }
    var waitingThreads: [CodeThread] { openThreads.filter { $0.status == .waiting }.sorted { $0.updatedAt > $1.updatedAt } }
    var runningThreads: [CodeThread] { openThreads.filter { $0.status == .running } }
    var finishedThreads: [CodeThread] { openThreads.filter { $0.status == .finished }.sorted { $0.updatedAt > $1.updatedAt } }

    /// Everything that needs him: open "needs" mail plus threads waiting on him.
    var needsCount: Int { mailCount(.needs) + waitingThreads.count }

    var digestItems: [DigestItem] {
        let byId = Dictionary(mails.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return (digest?.items ?? []).filter { closed[$0.id] == nil && (byId[$0.id]?.isOpen ?? true) }
    }

    func mail(_ id: String) -> Mail? { mails.first { $0.id == id } }
    func machine(_ id: String?) -> Machine? { id.flatMap { id in machines.first { $0.id == id } } }

    func loadInbox() async {
        guard let latest = try? await api.inbox(), !Task.isCancelled else { return }
        inbox = latest
        if inbox.name(inboxFilter) == nil { inboxFilter = nil }
    }

    func filteredMail(_ bucket: MailBucket) -> [Mail] {
        openMails(bucket).filter { inbox.includes($0, in: inboxFilter) }
    }

    func filteredCount(_ bucket: MailBucket) -> Int {
        inboxFilter == nil ? mailCount(bucket) : filteredMail(bucket).count
    }

    func moveMail(_ mail: Mail) {
        guard movingMail.insert(mail.id).inserted else { return }
        let target: MailBucket = mail.bucket == .needs ? .fyi : .needs
        Task {
            defer { movingMail.remove(mail.id) }
            do {
                try await api.label(mail.id, as: target)
                if self.mail(mail.id)?.bucket == mail.bucket {
                    patch(mail.id) { $0.bucket = target }
                    if target == .needs {
                        mailCounts?.needs += 1
                        mailCounts?.fyi -= 1
                    } else {
                        mailCounts?.needs -= 1
                        mailCounts?.fyi += 1
                    }
                }
                Haptics.success()
                show(target == .needs ? "Moved to Need you" : "Moved to FYI")
                await refresh()
            } catch {
                Haptics.error()
                show("Couldn’t move this message. Try again.")
            }
        }
    }

    /// The mails the list shows, in order: open mail of the tab, filtered, grouped by day.
    func visibleMails() -> [Mail] {
        guard mailTab == .needs || mailTab == .fyi else { return [] }
        return filteredMail(mailTab == .fyi ? .fyi : .needs)
    }

    func patch(_ id: String, _ change: (inout Mail) -> Void) {
        guard let i = mails.firstIndex(where: { $0.id == id }) else { return }
        change(&mails[i])
    }

    // MARK: - Mail actions

    private static let tifmailStatus: [MailState: String] = [.archived: "done", .snoozed: "waiting", .sent: "done"]

    /// Close a mail out: Done (archived) or Waiting on them (snoozed). Offers undo.
    /// `pop: false` keeps the reader open, for when it moves on to the next mail itself.
    func resolve(_ id: String, _ state: MailState, pop: Bool = true) {
        guard let mail = mail(id), mail.isOpen else { return }
        patch(id) { $0.state = state }
        closed[id] = .now
        Haptics.success()
        if pop { self.pop(mail: id) }
        Push.clear(mails: [id])
        Task {
            do { try await api.setStatus([id], Self.tifmailStatus[state] ?? "done") } catch {
                closed[id] = nil
                patch(id) { $0.state = .open }
                show("Logios refused the change: \(error.localizedDescription)")
            }
        }
        show(state == .snoozed ? "Marked waiting" : "Marked done") { [weak self] in
            guard let self else { return }
            self.closed[id] = nil
            self.patch(id) { $0.state = .open }
            Task { try? await api.setStatus([id], "open") }
        }
    }

    /// Many at once, with one toast and one undo.
    func resolveAll(_ ids: [String], message: String) {
        let target = Set(ids.filter { id in mails.contains { $0.id == id && $0.isOpen } })
        guard !target.isEmpty else { return }
        for i in mails.indices where target.contains(mails[i].id) { mails[i].state = .archived }
        target.forEach { closed[$0] = .now }
        Haptics.success()
        let list = Array(target)
        Push.clear(mails: list)
        Task {
            do { try await api.setStatus(list, "done") } catch {
                for id in list {
                    closed[id] = nil
                    patch(id) { $0.state = .open }
                }
                show("Logios refused the change: \(error.localizedDescription)")
                await refresh()
            }
        }
        show(message) { [weak self] in
            guard let self else { return }
            list.forEach { self.closed[$0] = nil }
            for i in self.mails.indices where target.contains(self.mails[i].id) { self.mails[i].state = .open }
            Task { try? await api.setStatus(list, "open") }
        }
    }

    func loadMail(_ id: String) async {
        guard !Task.isCancelled, live, let m = mail(id), m.loaded != true else { return }
        await mailLoads.request(id) { [self] in await fetchMail(id) }.value
    }

    private func fetchMail(_ id: String) async {
        do {
            let d = try await api.mail(id)
            guard !Task.isCancelled, api.pairing.current else { return }
            failedLoads.remove(id)
            patch(id) { m in
                m.loaded = true
                m.messages = d.messages ?? []
                if let last = d.messages?.last(where: { $0.kind == .incoming }) { m.body = last.text }
                if let s = d.summary { m.summary = s }
                if let b = d.brief, !b.isEmpty { m.brief = b; m.briefState = .ready }
                if m.draft == nil { m.draft = d.draft }
            }
        } catch {
            guard !Task.isCancelled else { return }
            patch(id) { $0.loaded = false }
            failedLoads.insert(id)
        }
    }
    var failedLoads: Set<String> = []

    /// A mail newer than the last snapshot (opened from a notification): refresh
    /// a few times, then load it by id. Keeps trying while the reader is open and
    /// the board can't be reached.
    func awaitMail(_ id: String, from: String? = nil, subject: String? = nil) {
        guard awaitingMail != id else { return }
        awaitingMail = id
        Task {
            for _ in 0..<3 where mail(id) == nil {
                let ok = await refresh()
                if mail(id) == nil { try? await Task.sleep(for: .seconds(ok ? 1 : 2)) }
            }
            var tries = 0
            while mail(id) == nil, closed[id] == nil, tries < 20, onStack(id) {
                // The board answered and has no such mail: stop, the reader says so.
                if await loadMissingMail(id, from: from, subject: subject) { break }
                if mail(id) != nil { break }
                tries += 1
                try? await Task.sleep(for: .seconds(3))
                await refresh()
            }
            if awaitingMail == id { awaitingMail = nil }
        }
    }

    private func onStack(_ id: String) -> Bool {
        homePath.contains(.mail(id)) || mailPath.contains(.mail(id))
    }

    /// The conversation from `GET /api/mail/<id>`, which has only its messages;
    /// the notification gives the sender and subject. True when the board
    /// answered without a message for it: it has no such mail.
    @discardableResult
    private func loadMissingMail(_ id: String, from: String?, subject: String?) async -> Bool {
        guard mail(id) == nil, closed[id] == nil else { return false }
        guard let d = try? await api.mail(id) else { return false }
        guard let messages = d.messages, let last = messages.last(where: { $0.kind == .incoming }) ?? messages.last else { return true }
        guard mail(id) == nil, closed[id] == nil else { return false }
        let sender = from?.trimmingCharacters(in: .whitespaces) ?? ""
        let m = Mail(
            id: id, from: sender.isEmpty ? last.sender : sender, address: "", subject: subject ?? "",
            receivedAt: last.at, summary: d.summary ?? "", brief: d.brief, body: last.text, draft: d.draft,
            bucket: .needs, state: .open, count: messages.count, messages: messages, loaded: true,
            briefState: d.brief?.isEmpty == false ? .ready : nil
        )
        standIns[id] = m
        mails.append(m)
        return false
    }

    func retryLoad(_ id: String) async {
        if !live { await refresh() }
        guard live else { return }
        failedLoads.remove(id)
        await loadMail(id)
    }

    /// Hermes reads the conversation. Never automatic: it spends his subscription.
    func requestBrief(_ id: String) async {
        guard live, let m = mail(id), m.briefState != .loading else { return }
        briefStartedAt[id] = .now
        Haptics.tap()
        patch(id) { $0.briefState = .loading }
        do {
            let d = try await api.brief(id)
            patch(id) { m in
                m.briefState = .ready
                m.brief = d.brief ?? []
                if let s = d.summary { m.summary = s }
                if (m.draft ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, let dr = d.draft { m.draft = dr }
            }
            Haptics.success()
        } catch {
            patch(id) { $0.briefState = .error }
            Haptics.error()
        }
    }

    /// Hermes writes the reply now; with an instruction it revises the current draft.
    func draftWithHermes(_ id: String, instruction: String? = nil) async {
        guard live, let m = mail(id), m.drafting != true else { return }
        Haptics.tap()
        patch(id) { $0.drafting = true }
        let current = m.draft?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false ? m.draft : nil
        do {
            let d = try await api.writeDraft(id, instruction: instruction, current: current)
            guard let draft = d.draft else { throw API.Failure(message: "no draft came back") }
            patch(id) { m in
                m.drafting = false
                m.draft = draft
                m.draftSaved = false
                if m.points.isEmpty, let b = d.brief, !b.isEmpty {
                    m.brief = b
                    m.briefState = .ready
                    if let s = d.summary { m.summary = s }
                }
            }
            Haptics.success()
        } catch {
            patch(id) { $0.drafting = false }
            show("Hermes couldn't write the reply: \(error.localizedDescription)")
            Haptics.error()
        }
    }

    func updateDraft(_ id: String, _ text: String) {
        patch(id) { $0.draft = text; $0.draftSaved = false }
    }

    func discardDraft(_ id: String) {
        patch(id) { $0.draft = nil; $0.draftSaved = false }
    }

    var savingDraft: String?

    /// Hand the reply to Logios as a draft; it then lives in Drafts, where it is edited and sent.
    @discardableResult
    func saveDraft(_ id: String, sending review: ReplyReview? = nil) async -> MailDraft? {
        guard let m = mail(id), let body = m.draft, !body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, savingDraft == nil else { return nil }
        guard draft(id) == nil, review == nil || review == ReplyReview(m) else {
            show("The reply changed. Review it in Drafts.")
            return nil
        }
        savingDraft = id
        defer { savingDraft = nil }
        do {
            var saved = try await api.saveDraft(id, body: body)
            if let review {
                // A later list refresh cannot confirm which revision this request created.
                guard let saved, review.matches(saved), mail(id).flatMap(ReplyReview.init) == review,
                      draftEdits[id] == nil, leavingDrafts[id] == nil,
                      draft(id) == nil || draft(id) == saved else {
                    show("Nothing sent. Check the reply in Drafts.")
                    return nil
                }
            }
            if let saved {
                drafts.removeAll { $0.id == saved.id }
                drafts.insert(saved, at: 0)
            } else {
                // Logios took it but was slow to make it: look again.
                await refreshDrafts()
                saved = draft(forMail: id)
            }
            patch(id) { $0.draft = saved == nil ? $0.draft : nil; $0.draftSaved = true }
            if review == nil {
                Haptics.success()
                show("Saved to Drafts")
            }
            return saved
        } catch {
            Haptics.error()
            show("Logios didn't take the draft: \(error.localizedDescription)")
            return nil
        }
    }

    // MARK: - Briefing

    func refreshDigest() async {
        guard digestState != .loading else { return }
        digestState = .loading
        digestPending = true
        Haptics.tap()
        do {
            let d = try await api.digest()
            digestPending = false
            digest = d
            digestState = .idle
            Haptics.success()
            await refresh()
        } catch {
            digestPending = false
            digestState = .error
        }
    }

    // MARK: - Subscriptions

    func setPaused(_ id: String, _ paused: Bool) {
        guard let i = subscriptions.firstIndex(where: { $0.id == id }) else { return }
        subscriptions[i].paused = paused ? true : nil
        Haptics.tap()
        saveSubscriptions()
    }

    func removeSubscription(_ id: String) {
        let before = subscriptions
        guard let removed = before.first(where: { $0.id == id }) else { return }
        subscriptions.removeAll { $0.id == id }
        saveSubscriptions()
        show("\(removed.name) \(removed.plan) removed") { [weak self] in
            self?.subscriptions = before
            self?.saveSubscriptions()
        }
    }

    private func saveSubscriptions() {
        let subs = subscriptions
        Task { try? await api.saveSubscriptions(subs) }
    }

    // MARK: - Toasts

    func show(_ message: String, link: (String, URL)? = nil, seconds: Double? = nil, undo: (() -> Void)? = nil) {
        toastTask?.cancel()
        withAnimation(.spring(response: 0.38, dampingFraction: 0.86)) {
            toast = Toast(message: message, undo: undo, link: link.map { (label: $0.0, url: $0.1) })
        }
        toastTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds ?? (undo == nil ? 3.2 : 5)))
            guard !Task.isCancelled else { return }
            self?.dismissToast()
        }
    }

    func dismissToast() {
        withAnimation(.easeOut(duration: 0.2)) { toast = nil }
    }

    // MARK: - Hermes

    /// Sent, nothing back yet: the breathing mark instead of an empty reply.
    var hermesTyping: Bool {
        guard let last = streamingReply else { return false }
        return last.text.isEmpty && last.activity == nil
    }
    /// The reply being written in this chat. Messages sent meanwhile can sit after it.
    var streamingReply: ChatMessage? { chat.last { $0.role == .hermes && $0.streaming } }
    var hermesStreaming: Bool { streamingReply != nil }

    func loadChatModels() async {
        guard !loadingModels else { return }
        loadingModels = true
        defer { loadingModels = false }
        guard let m = try? await api.chatModels() else { return }
        chatModels = m
        if let effort = chatEffort, !m.efforts.contains(effort) { chatEffort = nil }
    }

    /// The model the next message goes to.
    var activeChatModel: ChatModels.Option? {
        guard let m = chatModels else { return nil }
        let id = chatModel ?? m.current
        return m.models.first { $0.id == id }
    }

    /// Only a tap on the latest completed review can grant permission.
    func approve(_ message: ChatMessage) {
        guard chat.last?.id == message.id, let id = message.runId,
              !hermesStreaming, !message.error, let action = chat.last?.mail?.approvalTitle else { return }
        chat.append(ChatMessage(role: .me, text: action))
        startReply(action, delivery: ChatDelivery(textModel: chatModel), approval: id)
    }

    func cancelReview(_ message: ChatMessage) async {
        guard chat.last?.id == message.id, let id = message.runId else { return }
        do {
            try await api.stopReply(id)
            edit(id) { $0.mail?.confirm = false; $0.mail?.more = false }
            saveChats()
        } catch { show("Couldn’t cancel the review. Try again.") }
    }

    /// Send now, or, while Hermes is still answering, show it in the chat and send
    /// it when that reply ends.
    @discardableResult
    func sendChat(_ raw: String, images: [ChatAttachment] = []) -> Bool {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !images.isEmpty else { return false }
        let delivery: ChatDelivery
        if images.isEmpty {
            delivery = ChatDelivery(textModel: chatModel)
        } else {
            guard let photos = ChatDelivery(photoModel: chatModels?.routes?.vision,
                                            available: chatModels?.models.map(\.id) ?? [],
                                            images: images.map(\.dataURL)) else {
                show(chatModels == nil ? "Can’t check the photo model. Try again." : "Choose a photo model in AI defaults first.")
                Task { await loadChatModels() }
                return false
            }
            delivery = photos
        }
        Haptics.tap()
        let message = ChatMessage(
            role: .me, text: text, images: images.isEmpty ? nil : images.map(\.thumb),
            queued: hermesStreaming ? true : nil,
            queuedModel: hermesStreaming && images.isEmpty ? (chatModel ?? "") : nil
        )
        chat.append(message)
        if hermesStreaming {
            if !images.isEmpty { queuedPhotos[message.id] = delivery }
            saveChats()
        } else {
            startReply(text, delivery: delivery)
        }
        return true
    }

    @ObservationIgnored private var queuedPhotos: [String: ChatDelivery] = [:]

    /// Merge adjacent text for the same model. Keep each photo request separate
    /// so unrelated text never goes to the photo model.
    private func sendQueued() {
        guard !hermesStreaming else { return }
        while let first = chat.firstIndex(where: { $0.queued == true }) {
            let message = chat[first]
            chat[first].queued = nil
            chat[first].queuedModel = nil
            guard let delivery = ChatDelivery.queued(textModel: message.queuedModel, thumbnails: message.images,
                                                      photos: queuedPhotos.removeValue(forKey: message.id)) else {
                chat[first].error = true
                saveChats()
                continue
            }
            var texts = [message.text]
            if message.images == nil {
                for i in (first + 1)..<chat.count where chat[i].queued == true {
                    guard chat[i].images == nil, chat[i].queuedModel == message.queuedModel else { break }
                    chat[i].queued = nil
                    chat[i].queuedModel = nil
                    texts.append(chat[i].text)
                }
            }
            startReply(texts.joined(separator: "\n\n"), delivery: delivery)
            return
        }
    }

    private func startReply(_ text: String, delivery: ChatDelivery, approval: String? = nil) {
        let last = chat.last { $0.role == .hermes && $0.runId != nil }
        let previous = approval ?? (last?.error == false ? last?.runId : nil)
        let model = delivery.model
        let runId = UUID().uuidString.lowercased()
        let selected = chatModels?.models.first { $0.id == (model ?? chatModels?.current) }
        let label = selected.map { m in chatEffort.map { "\(m.label) · \($0.capitalized)" } ?? m.label }
        // A chat's first message gives it its own session on the board.
        // (His message is already in the chat here, so look for an answer, not for an empty chat.)
        if chatThread.session == nil && !chat.contains(where: { $0.role == .hermes && !$0.id.hasPrefix("feed-") }) {
            chatThread.session = "board-ios-\(UUID().uuidString.lowercased().prefix(12))"
        }
        chat.append(ChatMessage(role: .hermes, text: "", streaming: true, model: label, runId: runId))
        saveChats()
        HermesLive.start(runId: runId, api: api)
        follow(runId, api.sendChat(text, images: delivery.images, id: runId, session: chatThread.session, label: label, model: model, effort: chatEffort, previous: previous, confirm: approval != nil))
    }

    /// Pick up every reply still being written, in this chat and the earlier ones:
    /// on coming back, from the Live Activity, a notification, or another chat.
    /// `restart` drops the connections there are for new ones (after the app was
    /// away they can be dead without saying so). The board starts each with where
    /// the reply stands, so nothing is lost or doubled.
    func resumeChat(restart: Bool = false) {
        let running = (chat + pastChats.flatMap(\.messages)).compactMap { $0.streaming ? $0.runId : nil }
        for id in running where restart || follows[id] == nil {
            follow(id, api.followReply(id))
        }
        sendQueued()
    }

    /// The Live Activity, the widget or a notification for Hermes was tapped:
    /// open the chat `id` is in (a reply's run id, or a scheduled message's id)
    /// and bring it into view. A message the phone doesn't have yet comes with
    /// the next snapshot; until then the chat is open as it is.
    func openReply(_ id: String?) {
        tab = .hermes
        defer { resumeChat(restart: true) }
        guard let id else { return }
        pendingFeed = nil
        if reveal(id) { return }
        pendingFeed = id
        Task {
            for attempt in 1...5 where pendingFeed == id {
                await refresh()
                if pendingFeed != id { break }
                try? await Task.sleep(for: .seconds(Double(attempt)))
            }
            if pendingFeed == id { pendingFeed = nil }
        }
    }

    /// Switch to the chat holding run or feed message `id` and scroll to it.
    /// False when no chat on the phone has it.
    private func reveal(_ id: String) -> Bool {
        let matches: (ChatMessage) -> Bool = { $0.runId == id || $0.id == "feed-\(id)" }
        if chat.first(where: matches) == nil {
            guard let past = pastChats.first(where: { $0.messages.contains(where: matches) }) else { return false }
            openChat(past.id)
        }
        // A reply still being written stays followed at the bottom.
        if let m = chat.first(where: matches), !m.streaming { chatFocus = ChatFocus(id: m.id) }
        return true
    }

    func stopChat() {
        guard let m = streamingReply, let id = m.runId else { return }
        Task {
            try? await api.stopReply(id)
            // The stream brings the stop back; if the board can't be reached, stop here.
            try? await Task.sleep(for: .seconds(3))
            guard chat.contains(where: { $0.runId == id && $0.streaming }) else { return }
            follows[id]?.task.cancel()
            follows[id] = nil
            settle(id, failed: false, stopped: true)
        }
    }

    /// Start over. The chat so far stays in the list of earlier chats; a reply
    /// still being written there keeps coming in.
    func newChat() {
        archiveCurrent()
        withAnimation(.easeInOut(duration: 0.22)) {
            chatThread = ChatThread()
            chat = []
        }
        chatDraft = ""
        chatAttachments = []
        saveChats()
    }

    /// Go back to an earlier chat; Hermes still remembers it.
    func openChat(_ id: String) {
        guard id != chatThread.id, let i = pastChats.firstIndex(where: { $0.id == id }) else { return }
        let next = pastChats.remove(at: i)
        archiveCurrent()
        withAnimation(.easeInOut(duration: 0.22)) {
            chatThread = next
            chat = next.messages
        }
        let draft = pendingComposers.removeValue(forKey: id)
        chatDraft = draft?.text ?? ""
        chatAttachments = draft?.photos ?? []
        saveChats()
        resumeChat()
    }

    func deleteChat(_ id: String) {
        guard let old = pastChats.first(where: { $0.id == id }) else { return }
        forgetPending(in: old)
        pastChats.removeAll { $0.id == id }
        saveChats()
    }

    /// Unsent text and full photos stay in memory with the conversation they belong to.
    @ObservationIgnored private var pendingComposers: [String: (text: String, photos: [ChatAttachment])] = [:]

    private func forgetPending(in thread: ChatThread) {
        pendingComposers[thread.id] = nil
        for message in thread.messages { queuedPhotos[message.id] = nil }
    }

    private func archiveCurrent() {
        if !chatDraft.isEmpty || !chatAttachments.isEmpty {
            pendingComposers[chatThread.id] = (chatDraft, chatAttachments)
        } else if chat.isEmpty { return }
        chatThread.messages = chat
        pastChats.insert(chatThread, at: 0)
        for old in pastChats.dropFirst(30) { forgetPending(in: old) }
        pastChats = Array(pastChats.prefix(30))
    }

    /// Listen to reply `id` and write what arrives into its message, wherever
    /// that chat is now. A newer follow of the same reply replaces this one.
    private func follow(_ id: String, _ stream: AsyncThrowingStream<API.ChatEvent, Error>) {
        follows[id]?.task.cancel()
        let token = UUID()
        let task = Task { [self] in
            // A little longer on screen after he leaves; then the board moves the Live Activity.
            let background = BackgroundTask.begin { [weak self] in self?.unfollow(id, token) }
            defer { BackgroundTask.end(background) }
            var attempt = 0
            var source = stream
            while !Task.isCancelled {
                do {
                    for try await event in source {
                        // A replaced listener writes nothing more.
                        guard !Task.isCancelled else { return }
                        attempt = 0
                        if apply(event, to: id) { unfollow(id, token); return }
                    }
                } catch let failure as API.Failure {
                    guard !Task.isCancelled else { return }
                    edit(id) { $0.text = failure.message; $0.error = true }
                    settle(id, failed: true, stopped: false)
                    unfollow(id, token)
                    return
                } catch is API.RunGone {
                    guard !Task.isCancelled else { return }
                    // Restarted, or the reply is older than the dozen the board keeps.
                    edit(id) { $0.text = $0.text.isEmpty ? "The board no longer has this reply." : $0.text }
                    settle(id, failed: true, stopped: false)
                    unfollow(id, token)
                    return
                } catch {
                    if Task.isCancelled { return }
                }
                if Task.isCancelled { return }
                // Dropped before the end: pick it up again where it is.
                attempt += 1
                guard attempt <= 4 else {
                    edit(id) { $0.activity = "Can't reach the board" }
                    break
                }
                try? await Task.sleep(for: .seconds(Double(attempt) * 2))
                source = api.followReply(id)
            }
            // Given up for now; the next refresh or return to the app tries again.
            unfollow(id, token)
        }
        follows[id] = (token, task)
    }

    private func unfollow(_ id: String, _ token: UUID) {
        guard let f = follows[id], f.token == token else { return }
        follows[id] = nil
        f.task.cancel()
    }

    /// Returns true once the reply is finished.
    private func apply(_ event: API.ChatEvent, to id: String) -> Bool {
        switch event {
        case .state(let s):
            edit(id) { m in
                m.text = s.text
                m.activity = s.activity
                m.tool = s.tool
                m.steps = s.steps
                m.error = s.failed
                m.mail = s.mail
            }
            if s.done { settle(id, failed: s.failed, stopped: s.stopped == true); return true }
        case .delta(let t):
            edit(id) { $0.text += t; $0.activity = nil; $0.tool = nil }
        case .activity(let label, let tool):
            edit(id) { $0.activity = label; $0.tool = tool; $0.steps = ($0.steps ?? 0) + 1 }
        case .error(let message):
            edit(id) { $0.error = true; $0.text = message }
        case .done(let s):
            if let s { edit(id) { $0.text = s.text; $0.error = s.failed; $0.mail = s.mail } }
            settle(id, failed: s?.failed ?? false, stopped: s?.stopped == true)
            return true
        case .beat:
            return false
        }
        if let m = message(id) { HermesLive.update(id, message: m) }
        if Date().timeIntervalSince(lastChatSave) > 3 { saveChats() }
        return false
    }

    private func settle(_ id: String, failed: Bool, stopped: Bool) {
        edit(id) { m in
            m.streaming = false
            if stopped || failed { m.mail = nil }
            if failed { m.error = true }
            m.activity = nil
            m.tool = nil
            if stopped && m.text.isEmpty { m.text = "Stopped." }
        }
        if let m = message(id) {
            if let mail = m.mail {
                if let change = mail.statusChange, change.state == "open" {
                    for key in change.ids { closed[key] = nil }
                }
                if mail.statusChange != nil || mail.labels != nil || mail.drafts?.isEmpty == false {
                    Task { await refresh() }
                }
            }
            HermesLive.end(id, message: m, stopped: stopped)
            if !stopped { if failed { Haptics.error() } else { Haptics.success() } }
        }
        saveChats()
        if chat.contains(where: { $0.runId == id }) { sendQueued() }
    }

    private func message(_ runId: String) -> ChatMessage? {
        chat.first { $0.runId == runId } ?? pastChats.lazy.flatMap(\.messages).first { $0.runId == runId }
    }

    private func edit(_ runId: String, _ change: (inout ChatMessage) -> Void) {
        if let i = chat.firstIndex(where: { $0.runId == runId }) { change(&chat[i]); return }
        for t in pastChats.indices {
            if let i = pastChats[t].messages.firstIndex(where: { $0.runId == runId }) { change(&pastChats[t].messages[i]); return }
        }
    }

    private func saveChats() {
        lastChatSave = .now
        chatThread.messages = chat
        archive.save(current: chatThread, past: pastChats)
    }

    // MARK: Messages Hermes sent on his own

    private var feedSeenKey: String { "hermesFeedSeen." + scope }

    /// Scheduled jobs and posted messages join the open chat once each, in time
    /// order, the way the web board's chat takes them (`withFeed` in its store).
    /// A phone that has never seen the feed gets the last three days. The one a
    /// notification asked for always comes in, and is brought into view.
    private func mergeFeed(_ feed: [FeedMessage]) {
        let feed = feed.filter { !$0.id.isEmpty }
        guard !feed.isEmpty else { return }
        let had = UserDefaults.standard.stringArray(forKey: feedSeenKey)
        let seen = Set(had ?? [])
        let inChats = Set((chat + pastChats.flatMap(\.messages)).map(\.id))
        let since: Millis = had == nil ? (Date().timeIntervalSince1970 - 3 * 86400) * 1000 : 0
        let fresh = feed.filter { f in
            !inChats.contains("feed-\(f.id)") && ((!seen.contains(f.id) && f.at >= since) || f.id == pendingFeed)
        }
        let newIds = feed.map(\.id).filter { !seen.contains($0) }
        if had == nil || !newIds.isEmpty {
            UserDefaults.standard.set(Array(((had ?? []) + newIds).suffix(300)), forKey: feedSeenKey)
        }
        if !fresh.isEmpty {
            withAnimation(.easeInOut(duration: 0.22)) {
                for f in fresh.sorted(by: { $0.at < $1.at }) {
                    let m = ChatMessage(id: "feed-\(f.id)", role: .hermes, text: Self.feedText(f), at: f.at.date)
                    // Never slide anything in above a reply that is still being written.
                    let i = hermesStreaming ? chat.endIndex : (chat.firstIndex { $0.at > m.at } ?? chat.endIndex)
                    chat.insert(m, at: i)
                }
            }
            saveChats()
        }
        if let id = pendingFeed, reveal(id) { pendingFeed = nil }
    }

    /// Its title in bold, then the message; an image becomes a link to the board's copy.
    static func feedText(_ f: FeedMessage) -> String {
        let lines = f.text.components(separatedBy: "\n").compactMap { line -> String? in
            let t = line.trimmingCharacters(in: .whitespaces)
            guard t.hasPrefix("MEDIA:") else { return line }
            let ref = t.dropFirst(6).trimmingCharacters(in: .whitespaces)
            if ref.hasPrefix("http://") || ref.hasPrefix("https://") { return "[Image](\(ref))" }
            if ref.hasPrefix("/api/") { return "[Image](\(Shared.server.appending(path: String(ref.dropFirst())).absoluteString))" }
            return nil
        }
        let body = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        guard let title = f.title?.trimmingCharacters(in: .whitespaces), !title.isEmpty else { return body }
        return "**\(title)**\n\n\(body)"
    }
}

/// The chats with Hermes, kept on the phone between launches.
struct ChatArchive {
    let scope: String
    private var root: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0] }
    private var dir: URL { root.appending(path: scope, directoryHint: .isDirectory) }
    private var file: URL { dir.appending(path: "chats.json") }

    private struct Saved: Codable {
        var current: ChatThread
        var past: [ChatThread]
    }

    func load() -> (current: ChatThread, past: [ChatThread]) {
        // Associate a pre-upgrade archive only with the credential present at
        // first launch. Never resume queued work from an unscoped archive.
        let marker = "originalChatScope"
        let defaults = UserDefaults.standard
        if defaults.string(forKey: marker) == nil { defaults.set(scope, forKey: marker) }
        guard scope != "unpaired" else { return (ChatThread(), []) }
        let decoder = JSONDecoder()
        if let data = try? Data(contentsOf: file), let saved = try? decoder.decode(Saved.self, from: data) {
            return (tidy(saved.current), saved.past.map { tidy($0) })
        }
        guard defaults.string(forKey: marker) == scope else { return (ChatThread(), []) }
        for name in ["chats.json", "chat.json"] {
            var old = root.appending(path: name)
            guard let data = try? Data(contentsOf: old) else { continue }
            var flags = URLResourceValues()
            flags.isExcludedFromBackup = true
            try? old.setResourceValues(flags)
            if let saved = try? decoder.decode(Saved.self, from: data) {
                return (tidy(saved.current, legacy: true), saved.past.map { tidy($0, legacy: true) })
            }
            if let list = try? decoder.decode([ChatMessage].self, from: data) {
                return (tidy(ChatThread(session: nil, messages: list), legacy: true), [])
            }
        }
        return (ChatThread(), [])
    }

    /// A reply with a run id may still be on its way on the board; the rest were cut off.
    private func tidy(_ t: ChatThread, legacy: Bool = false) -> ChatThread {
        var t = t
        t.messages = t.messages.map { m in
            var m = m
            if m.queued == true && m.images != nil {
                m.queued = nil
                m.queuedModel = nil
                m.error = true
            }
            if legacy { m.queued = false; m.runId = nil }
            if m.streaming && m.runId == nil { m.streaming = false; m.activity = nil }
            return m
        }
        return t
    }

    func save(current: ChatThread, past: [ChatThread]) {
        guard scope != "unpaired" else { return }
        var current = current
        current.messages = Array(current.messages.suffix(120))
        var directory = dir
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            try directory.setResourceValues(flags)
            try JSONEncoder().encode(Saved(current: current, past: past.filter { !$0.messages.isEmpty }))
                .write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch { return }
    }
}
