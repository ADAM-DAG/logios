import SwiftUI

// MARK: - Peek

/// What a long press lifts out: a grey panel with the full story.
struct PeekCard<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8, content: content)
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card)
    }
}

struct PeekLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 6) {
            configuration.icon.frame(width: 16)
            configuration.title
        }
    }
}

// MARK: - Tiles

/// The two numbers that matter first: mail that needs him, and code agents
/// waiting on him (or, when none are, how many are working).
struct GlanceTiles: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let needs = store.mailCount(.needs)
        let waiting = store.waitingThreads
        let running = store.runningThreads.filter { $0.parentId == nil }

        HStack(spacing: 12) {
            GlanceTile(icon: "envelope", value: needs, label: needs == 1 ? "needs you" : "need you",
                       onOpen: { [store] in store.openMail(.needs) },
                       actions: [
                           PeekAction(title: "Need you", icon: "envelope") { [store] in Self.openMail(store, .needs) },
                           PeekAction(title: "FYI", icon: "tray") { [store] in Self.openMail(store, .fyi) },
                           PeekAction(title: "Handled", icon: "checkmark.circle") { [store] in Self.openMail(store, .handled) },
                       ]) { [mails = store.openMails(.needs)] in
                NeedsPeek(mails: mails, total: needs)
            }

            let shown = waiting.isEmpty ? running : waiting + running
            GlanceTile(icon: "terminal", value: waiting.isEmpty ? running.count : waiting.count,
                       label: waiting.isEmpty ? "running" : "waiting on you", dot: waiting.isEmpty ? nil : Palette.warn,
                       onOpen: { [store] in store.openCode(.threads) }, actions: []) { [names = machineNames] in
                ThreadsPeek(threads: shown, empty: "Nothing running.", machines: names)
            }
        }
    }

    private var machineNames: [String: String] {
        Dictionary(store.machines.map { ($0.id, $0.shortName) }, uniquingKeysWith: { a, _ in a })
    }

    private static func openMail(_ store: AppStore, _ tab: MailTab) {
        store.openMail(tab)
    }
}

private struct GlanceTile<Preview: View>: View {
    var icon: String
    var value: Int
    var label: String
    var dot: Color? = nil
    var onOpen: () -> Void
    var actions: [PeekAction]
    @ViewBuilder var preview: () -> Preview

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Image(systemName: icon)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.t3)
                    Spacer()
                    Image(systemName: "chevron.forward")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(Palette.t4)
                }
                .padding(.bottom, 8)
                Text("\(value)")
                    .font(.system(size: 34, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(Palette.t1)
                    .contentTransition(.numericText(value: Double(value)))
                HStack(spacing: 6) {
                    if let dot { Dot(color: dot, size: 7) }
                    Text(label).font(.subheadline).foregroundStyle(Palette.t3).lineLimit(1)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card, in: shape)
            .contentShape(shape)
        }
        .buttonStyle(PressStyle(scale: 0.97))
        .peek(radius: Radius.card, press: .card, open: onOpen, actions: { [actions] in actions }, preview: preview)
        .animation(Motion.smooth, value: value)
    }
}

/// The newest mail that needs him: who and what.
/// Previews live outside the app's environment, so they get plain data.
private struct NeedsPeek: View {
    var mails: [Mail]
    var total: Int

    var body: some View {
        let mails = mails.sorted { $0.receivedAt > $1.receivedAt }
        PeekCard {
            Text("Need you").font(.headline).foregroundStyle(Palette.t1)
            if mails.isEmpty {
                Text("Nothing needs you.").font(.subheadline).foregroundStyle(Palette.t3)
            }
            ForEach(mails.prefix(5)) { m in
                VStack(alignment: .leading, spacing: 1) {
                    HStack {
                        Text(m.from.isEmpty ? m.address : m.from).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1).lineLimit(1)
                        Spacer(minLength: 8)
                        Text(Fmt.mailTime(m.receivedAt)).font(.caption).monospacedDigit().foregroundStyle(Palette.t3)
                    }
                    Text(m.subject).font(.footnote).foregroundStyle(Palette.t2).lineLimit(1)
                }
                .padding(.top, 4)
            }
            if total > 5 {
                Text("and \(total - 5) more").font(.footnote).foregroundStyle(Palette.t3).padding(.top, 4)
            }
        }
    }
}

private struct ThreadsPeek: View {
    var threads: [CodeThread]
    var empty: String
    var machines: [String: String]

    var body: some View {
        PeekCard {
            Text("Threads").font(.headline).foregroundStyle(Palette.t1)
            if threads.isEmpty {
                Text(empty).font(.subheadline).foregroundStyle(Palette.t3)
            }
            ForEach(threads.prefix(6)) { t in
                HStack(spacing: 12) {
                    ThreadStatusIcon(status: t.status).frame(width: 16)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(t.title).font(.subheadline).foregroundStyle(Palette.t1).lineLimit(1)
                        Text([t.status == .waiting ? t.note : nil, t.project, t.machine.flatMap { machines[$0] }].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(Palette.t3).lineLimit(1)
                    }
                }
                .padding(.top, 4)
            }
        }
    }
}

// MARK: - Limits left

/// Every limit window as one row: what's left, a bar that drains, when it resets.
/// Long-press a row for the whole subscription.
struct LimitsLeftCard: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let subs = store.subscriptions.filter { !$0.isPaused && !$0.noData && !$0.windows.isEmpty }
        if !subs.isEmpty {
            Card(padded: false) {
                CardHeader(title: "Limits left")
                    .padding(.horizontal, 18)
                    .padding(.top, 16)
                    .padding(.bottom, 4)
                TimelineView(.periodic(from: .now, by: 30)) { ctx in
                    let now = ctx.date.timeIntervalSince1970 * 1000
                    VStack(spacing: 0) {
                        ForEach(subs) { sub in
                            ForEach(sub.windows) { w in
                                LimitLeftRow(sub: sub, w: w, now: now)
                            }
                        }
                    }
                }
                .padding(.bottom, 8)
            }
        }
    }
}

private struct LimitLeftRow: View {
    @Environment(AppStore.self) private var store
    var sub: Subscription
    var w: LimitWindow
    var now: Millis

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 8) {
                ProviderIcon(provider: sub.provider, color: Color(hex: sub.color), size: 15)
                Text("\(Text(sub.name).foregroundStyle(Palette.t1)) \(Text(w.label).foregroundStyle(Palette.t3))")
                    .font(.subheadline)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Left(window: w)
            }
            Meter(value: w.left, pace: w.resetsAt == 0 ? nil : 1 - Pace(w, now: now).elapsed, tone: Tone.limit(w.used))
            LimitFoot(w: w, resets: sub.resets, now: now)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .peek(open: { [store] in store.openCode(.usage) }) { [sub, now] in
            LimitPeek(sub: sub, now: now)
        }
        .accessibilityElement(children: .combine)
    }
}

/// One subscription in full: each window, how it's pacing, resets left.
private struct LimitPeek: View {
    var sub: Subscription
    var now: Millis

    var body: some View {
        PeekCard {
            HStack(spacing: 8) {
                ProviderIcon(provider: sub.provider, color: Color(hex: sub.color), size: 18)
                Text(sub.name).font(.headline).foregroundStyle(Palette.t1)
                Text(sub.plan).font(.headline.weight(.regular)).foregroundStyle(Palette.t3)
            }
            VStack(alignment: .leading, spacing: 16) {
                ForEach(sub.windows) { w in
                    VStack(alignment: .leading, spacing: 6) {
                        WindowRow(w: w, single: false, resets: sub.resets, now: now)
                        Text(paceLine(w)).font(.caption).foregroundStyle(Palette.t3)
                    }
                }
            }
            .padding(.top, 8)
            if let r = sub.resets, r > 0 {
                Label("\(r) reset\(r == 1 ? "" : "s") left", systemImage: "arrow.counterclockwise")
                    .labelStyle(PeekLabel()).font(.footnote).foregroundStyle(Palette.t2).padding(.top, 6)
            }
            if let at = sub.checkedAt {
                Text("Checked \(Fmt.agoText(at))").font(.caption).foregroundStyle(Palette.t3).padding(.top, 2)
            }
        }
    }

    private func paceLine(_ w: LimitWindow) -> String {
        guard w.resetsAt > 0 else { return "Window starts with your next use" }
        let gone = Fmt.percent(Pace(w, now: now).elapsed)
        return "\(Fmt.percent(min(1, w.used))) used · \(gone) of the window gone"
    }
}

// MARK: - Machines, only when something's off

/// Shown only when one of the watched machines is offline, under strain or has
/// a service down. Otherwise Home stays quiet about machines.
struct MachineAlerts: View {
    @Environment(AppStore.self) private var store

    struct Issue: Identifiable {
        var machine: Machine
        var text: String
        var bad: Bool
        var id: String { machine.id }
    }

    private var issues: [Issue] {
        store.machines.filter(\.primary).compactMap { m in
            if !m.online {
                let seen = m.lastSeen.map { ", seen \(Fmt.agoText($0))" } ?? ""
                return Issue(machine: m, text: "Offline\(seen)", bad: true)
            }
            var parts: [String] = []
            var bad = false
            if let s = m.stats {
                for (name, v) in [("CPU", s.cpu), ("Memory", s.memory), ("Disk", s.disk)] where v >= 0.9 {
                    // Load can run past the core count; past 100% it's simply maxed.
                    parts.append(v >= 1 ? "\(name) maxed" : "\(name) \(Fmt.percent(v))")
                    if v >= 0.95 { bad = true }
                }
            }
            let down = (m.services ?? []).filter { $0.status == .down }
            if !down.isEmpty {
                parts.append(down.count == 1 ? "\(down[0].name) down" : "\(down.count) services down")
                bad = true
            }
            return parts.isEmpty ? nil : Issue(machine: m, text: parts.joined(separator: " · "), bad: bad)
        }
    }

    var body: some View {
        let list = issues
        if !list.isEmpty {
            Card(padded: false) {
                Button { store.open(.machines) } label: {
                    CardHeader(title: "Machines", chevron: true).contentShape(Rectangle())
                }
                .buttonStyle(PressStyle(scale: 0.98))
                    .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 4)
                ForEach(list) { issue in
                    NavigationLink(value: Route.machine(issue.machine.id)) {
                        HStack(spacing: 12) {
                            Dot(color: issue.bad ? Palette.bad : Palette.warn, size: 8)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(issue.machine.name).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1).lineLimit(1)
                                Text(issue.text).font(.footnote).foregroundStyle(issue.bad ? Palette.bad : Palette.warn).lineLimit(1)
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 18)
                        .frame(minHeight: 54)
                    }
                    .buttonStyle(RowStyle())
                    .peek(open: { [store, id = issue.machine.id] in store.push(.machine(id)) }) { [machine = issue.machine] in
                        MachinePeek(machine: machine)
                    }
                }
                Color.clear.frame(height: 8)
            }
            .transition(.opacity.combined(with: .move(edge: .top)))
        }
    }
}

private struct MachinePeek: View {
    var machine: Machine

    var body: some View {
        PeekCard {
            HStack(spacing: 8) {
                Text(machine.name).font(.headline).foregroundStyle(Palette.t1)
                Spacer()
                Dot(color: machine.online ? Palette.ok : Palette.t4, size: 7)
                Text(machine.online ? "Online" : "Offline").font(.footnote).foregroundStyle(Palette.t3)
            }
            if let s = machine.stats {
                Vitals(s: s).padding(.top, 8)
            }
            let down = (machine.services ?? []).filter { $0.status == .down }
            ForEach(down) { svc in
                Label("\(svc.name) is down", systemImage: "exclamationmark.triangle")
                    .labelStyle(PeekLabel()).font(.footnote).foregroundStyle(Palette.bad)
            }
        }
    }
}
