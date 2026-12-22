import SwiftUI

// MARK: - Threads

/// One thread: status, title, where it runs, how long.
struct ThreadLine: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    var thread: CodeThread
    var compact = false
    var depth = 0

    var body: some View {
        NavigationLink(value: Route.thread(thread.id)) {
            HStack(spacing: 13) {
                ThreadStatusIcon(status: thread.status)
                    .frame(width: 16)
                VStack(alignment: .leading, spacing: 2) {
                    Text(thread.title)
                        .font(depth == 1 ? .footnote : .subheadline)
                        .foregroundStyle(thread.status == .finished ? Palette.t2 : Palette.t1)
                        .lineLimit(1)
                    Text(detail).font(.caption).foregroundStyle(Palette.t3).lineLimit(1)
                }
                Spacer(minLength: 8)
                TimelineView(.periodic(from: .now, by: 30)) { _ in
                    Text(time).font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
                }
            }
            .padding(.leading, depth == 1 ? 47 : 18)
            .padding(.trailing, 18)
            .frame(minHeight: depth == 1 ? 44 : 54)
        }
        .buttonStyle(RowStyle())
        .peek(open: { [store, id = thread.id] in store.push(.thread(id)) }, actions: { [openURL, thread] in
            thread.url.flatMap(URL.init(string:)).map { url in
                [PeekAction(title: "Open in T3 Code", icon: "arrow.up.forward.app") { openURL(url) }]
            } ?? []
        }) { [thread, machine = store.machine(thread.machine)?.name] in
            ThreadPeek(thread: thread, machine: machine)
        }
    }

    private var detail: String {
        let machine = store.machine(thread.machine)?.shortName
        let parts = [thread.status == .waiting ? thread.note : nil, thread.project, compact ? machine : thread.model].compactMap { $0 }
        return parts.joined(separator: " · ")
    }

    private var time: String {
        switch thread.status {
        case .waiting: Fmt.duration(Millis.now - thread.updatedAt)
        case .running: Fmt.duration(Millis.now - thread.startedAt)
        case .finished: Fmt.ago(thread.updatedAt)
        }
    }
}

struct ThreadStatusIcon: View {
    var status: ThreadStatus
    var body: some View {
        switch status {
        case .running: Spinner(size: 12)
        case .waiting: Dot(color: Palette.warn, size: 8).accessibilityLabel("Waiting on you")
        case .finished: Image(systemName: "checkmark.circle").font(.system(size: 14)).foregroundStyle(Palette.t3)
        }
    }
}

// MARK: - Token series (Code tab)

struct Series: Identifiable, Hashable {
    var id: String
    var name: String
    var color: Color
}

enum ProviderSeries {
    static let order = ["claude", "gemini", "chatgpt", "cursor", "copilot"]

    static func from(_ usage: [UsageDay], subs: [Subscription]) -> [Series] {
        let ids = Set(usage.flatMap { d in d.tokens.filter { $0.value > 0 }.map(\.key) })
        return ids.sorted { (order.firstIndex(of: $0) ?? 99, $0) < (order.firstIndex(of: $1) ?? 99, $1) }.map { id in
            let sub = subs.first { $0.provider == id }
            return Series(id: id, name: sub?.name ?? id.capitalized, color: sub.map { Color(hex: $0.color) } ?? Palette.provider(id))
        }
    }
}

struct Legend: View {
    var series: [Series]
    var body: some View {
        FlowLayout(spacing: 14, lineSpacing: 4) {
            ForEach(series) { s in
                HStack(spacing: 6) {
                    ProviderIcon(provider: s.id, color: s.color, size: 12)
                    Text(s.name).font(.caption).foregroundStyle(Palette.t3)
                }
            }
        }
    }
}


/// A thread in full on a long press: where it runs, what it's on, how long.
struct ThreadPeek: View {
    var thread: CodeThread
    var machine: String?

    var body: some View {
        PeekCard {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                ThreadStatusIcon(status: thread.status).frame(width: 16)
                Text(thread.title).font(.headline).foregroundStyle(Palette.t1).fixedSize(horizontal: false, vertical: true)
            }
            if thread.status == .waiting, let note = thread.note, !note.isEmpty {
                Text(note).font(.subheadline).foregroundStyle(Palette.warn).padding(.leading, 26)
            }
            VStack(alignment: .leading, spacing: 6) {
                row("folder", thread.project)
                if let machine { row("desktopcomputer", machine) }
                if !thread.model.isEmpty { row("cpu", thread.model) }
                row("clock", status)
                if thread.tokens > 0 { row("number", "\(Fmt.tokens(thread.tokens)) tokens") }
                if let pr = thread.pr { row("arrow.triangle.pull", "PR #\(pr)") }
            }
            .padding(.top, 6)
            .padding(.leading, 26)
        }
    }

    private var status: String {
        switch thread.status {
        case .waiting: "Waiting on you for \(Fmt.duration(Millis.now - thread.updatedAt))"
        case .running: "Running for \(Fmt.duration(Millis.now - thread.startedAt))"
        case .finished: "Finished \(Fmt.agoText(thread.updatedAt))"
        }
    }

    private func row(_ icon: String, _ text: String) -> some View {
        Label(text, systemImage: icon).labelStyle(PeekLabel()).font(.subheadline).foregroundStyle(Palette.t2).lineLimit(1)
    }
}
