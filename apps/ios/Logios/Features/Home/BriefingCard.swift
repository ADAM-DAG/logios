import SwiftUI

/// The first read of the day: Hermes goes through the inbox and picks out the
/// few things that need him, each with what to do and by when.
struct BriefingCard: View {
    @Environment(AppStore.self) private var store
    /// One line per item (Home). Long-press an item for Hermes's full note.
    var compact = false
    @State private var startedAt: Date?
    @State private var autoAsked = false

    private var loading: Bool { store.digestState == .loading }

    var body: some View {
        Card(padded: false) {
            header
                .padding(.horizontal, 18)
                .padding(.top, 16)

            if let digest = store.digest {
                let items = store.digestItems
                if !compact || items.isEmpty {
                Text(items.isEmpty ? "Nothing needs you." : digest.headline)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Palette.t1)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 18)
                    .padding(.top, 10)
                    .padding(.bottom, 8)
                    .id(digest.at)
                    .transition(.opacity.combined(with: .offset(y: 4)))
                }

                VStack(spacing: 0) {
                    ForEach(items) { item in
                        BriefingRow(item: item, compact: compact)
                            .transition(.asymmetric(insertion: .opacity, removal: .opacity.combined(with: .move(edge: .leading))))
                    }
                }
                .opacity(loading ? 0.55 : 1)
                .padding(.top, compact ? 6 : 0)
                .animation(Motion.smooth, value: items.map(\.id))

                Divider().overlay(Palette.line).padding(.top, 4)
                HStack(alignment: .center, spacing: 12) {
                    if !compact, let rest = digest.rest {
                        Text(rest).font(.footnote).foregroundStyle(Palette.t3).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 4)
                    Button {
                        store.openMail(.needs)
                    } label: {
                        HStack(spacing: 4) {
                            Text("All \(store.mailCount(.needs))")
                            Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(Palette.t4)
                        }
                        .font(.subheadline)
                        .foregroundStyle(Palette.t2)
                    }
                    .buttonStyle(PressStyle())
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
            } else if loading {
                BriefingSkeleton().padding(.vertical, 10)
            } else {
                HStack(spacing: 12) {
                    Text(store.digestState == .error || store.source(.hermes) != nil ? "Hermes couldn't write the briefing." : "No briefing yet.")
                        .font(.subheadline).foregroundStyle(Palette.t3)
                    Spacer()
                    LButton(kind: .soft) { Task { await store.refreshDigest() } } label: {
                        Text(store.digestState == .error ? "Try again" : "Ask Hermes")
                    }
                }
                .padding(18)
            }
        }
        .animation(Motion.smooth, value: store.digest?.at)
        .animation(Motion.smooth, value: loading)
        .onChange(of: loading, initial: true) { _, now in startedAt = now ? .now : nil }
        .task(id: store.live) {
            // First time, or a briefing older than 8 hours: ask once, quietly.
            guard store.live, !autoAsked, !loading, store.source(.hermes) == nil else { return }
            if let d = store.digest, Millis.now - d.at < 8 * 3_600_000 { return }
            autoAsked = true
            await store.refreshDigest()
        }
        .task(id: "\(store.live)\(store.digest?.at ?? 0)") {
            // Load the conversations behind the briefing so a long press shows the messages.
            guard store.live else { return }
            for item in store.digestItems.prefix(9) where !Task.isCancelled {
                await store.loadMail(item.id)
            }
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            LogiosMark(size: 18)
            Text("Briefing").font(.title3.weight(.semibold)).foregroundStyle(Palette.t1)
            if compact, store.digest != nil, !store.digestItems.isEmpty {
                Text("\(store.digestItems.count)").font(.title3).monospacedDigit().foregroundStyle(Palette.t3)
            }
            Spacer(minLength: 8)
            TimelineView(.periodic(from: .now, by: 1)) { ctx in
                Text(status(ctx.date))
                    .font(.footnote).monospacedDigit()
                    .foregroundStyle(Palette.t3)
                    .contentTransition(.opacity)
            }
            Button {
                Task { await store.refreshDigest() }
            } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Palette.t3)
                    .rotationEffect(.degrees(loading ? 360 : 0))
                    .animation(loading ? .linear(duration: 1.1).repeatForever(autoreverses: false) : .default, value: loading)
                    .frame(width: 30, height: 30)
                    .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .disabled(loading)
            .accessibilityLabel("Read the inbox again")
            .padding(.trailing, -8)
        }
    }

    private func status(_ now: Date) -> String {
        if loading {
            let secs = Int(now.timeIntervalSince(startedAt ?? now))
            return secs >= 4 ? "Reading your inbox · \(secs)s" : "Reading your inbox"
        }
        guard let d = store.digest else { return "" }
        let a = Fmt.ago(d.at)
        if compact { return a == "now" ? "Just now" : "\(a) ago" }
        return a == "now" ? "Updated just now" : "Updated \(a) ago"
    }
}

private struct BriefingRow: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    var item: DigestItem
    var compact = false

    private var icon: String {
        switch item.kind {
        case .reply: "arrowshape.turn.up.left"
        case .money: "banknote"
        case .deadline: "hourglass"
        case .appointment: "calendar"
        case .other: "circle.dotted"
        }
    }

    var body: some View {
        let loaded = store.mail(item.id) != nil
        let hasDraft = !(store.mail(item.id)?.draft ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        Button(action: open) {
            if compact { compactRow } else { fullRow }
        }
        .buttonStyle(RowStyle())
        .peek(open: open, actions: { actions(loaded: loaded, hasDraft: hasDraft) }) { [store, item] in
            MailPreview(store: store, id: item.id, item: item)
        }
    }

    /// Icon, title on one line, due date on the right.
    private var compactRow: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .regular))
                .foregroundStyle(Palette.t2)
                .frame(width: 28, height: 28)
                .background(Palette.fill, in: ConcentricRectangle(corners: .concentric(minimum: 7), isUniform: true))
            Text(item.title)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(Palette.t1)
                .lineLimit(1)
            Spacer(minLength: 8)
            if let due = item.due {
                let d = Fmt.due(due, short: true)
                Text(d.text)
                    .font(.footnote.weight(.medium)).monospacedDigit()
                    .foregroundStyle(d.tone == .normal ? Palette.t3 : d.tone.color)
                    .layoutPriority(1)
            }
        }
        .padding(.horizontal, 18)
        .frame(minHeight: 48)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var fullRow: some View {
            HStack(alignment: .top, spacing: 13) {
                Image(systemName: icon)
                    .font(.system(size: 14, weight: .regular))
                    .foregroundStyle(Palette.t2)
                    .frame(width: 32, height: 32)
                    .background(Palette.fill, in: ConcentricRectangle(corners: .concentric(minimum: 8), isUniform: true))
                VStack(alignment: .leading, spacing: 3) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(item.title)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.t1)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    Text(item.why)
                        .font(.footnote)
                        .foregroundStyle(Palette.t3)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    if let due = item.due {
                        let d = Fmt.due(due)
                        Text(d.text)
                            .font(.footnote.weight(.medium)).monospacedDigit()
                            .foregroundStyle(d.tone == .normal ? Palette.t2 : d.tone.color)
                            .padding(.top, 2)
                    }
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 11)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func actions(loaded: Bool, hasDraft: Bool) -> [PeekAction] {
        var list: [PeekAction] = []
        if loaded {
            if item.kind == .reply || hasDraft {
                list.append(PeekAction(title: hasDraft ? "Review reply" : "Draft reply", icon: "pencil.line") { [store, item] in
                    if store.live && !hasDraft { Task { await store.draftWithHermes(item.id) } }
                    store.openMail(item.id)
                })
            }
            list.append(PeekAction(title: "Done", icon: "checkmark") { [store, item] in store.resolve(item.id, .archived) })
            list.append(PeekAction(title: "Waiting on them", icon: "clock") { [store, item] in store.resolve(item.id, .snoozed) })
        }
        if let url = item.url.flatMap(URL.init(string:)) {
            list.append(PeekAction(title: "Open in Logios", icon: "arrow.up.forward.app") { [openURL] in openURL(url) })
        }
        return list
    }

    private func open() {
        if store.mail(item.id) != nil {
            store.openMail(item.id)
        } else if let url = item.url.flatMap(URL.init(string:)) {
            openURL(url)
        }
    }
}

private struct BriefingSkeleton: View {
    @State private var pulse = false
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array([0.72, 0.58, 0.66, 0.49].enumerated()), id: \.offset) { i, w in
                HStack(alignment: .top, spacing: 13) {
                    ConcentricRectangle(corners: .concentric(minimum: 8), isUniform: true).fill(Palette.fill).frame(width: 32, height: 32)
                    GeometryReader { geo in
                        VStack(alignment: .leading, spacing: 8) {
                            RoundedRectangle(cornerRadius: 3).fill(Palette.fill).frame(width: geo.size.width * w, height: 11)
                                .opacity(pulse ? 1 : 0.45)
                                .animation(.easeInOut(duration: 1.6).repeatForever().delay(Double(i) * 0.12), value: pulse)
                            RoundedRectangle(cornerRadius: 3).fill(Palette.fill.opacity(0.6)).frame(width: geo.size.width * min(1, w + 0.18), height: 9)
                        }
                        .padding(.top, 4)
                    }
                    .frame(height: 32)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
            }
        }
        .onAppear { pulse = true }
        .accessibilityLabel("Hermes is reading your inbox")
    }
}
