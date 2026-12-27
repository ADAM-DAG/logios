import SwiftUI
import WidgetKit

// The widget's views, shared with the app so a debug gallery can show them.

struct StatusEntry: TimelineEntry {
    var date: Date
    var needs: Int
    var top: DigestItem?
    var subs: [Subscription]
    var running: Int
    var stale: Bool
    var empty: Bool

    static let placeholder = StatusEntry(date: .now, needs: 7, top: nil, subs: [], running: 1, stale: false, empty: false)

    init(date: Date, needs: Int, top: DigestItem?, subs: [Subscription], running: Int, stale: Bool, empty: Bool) {
        self.date = date; self.needs = needs; self.top = top; self.subs = subs
        self.running = running; self.stale = stale; self.empty = empty
    }

    init(_ s: Snapshot, stale: Bool) {
        let closed = Shared.closedMails()
        let open = Set(s.mails.filter { $0.isOpen && closed[$0.id] == nil }.map(\.id))
        self.init(
            date: .now,
            needs: s.needsCount,
            top: s.digest?.items.first { open.contains($0.id) },
            subs: s.subscriptions.filter { !$0.isPaused },
            running: s.threads.filter { $0.status == .running && !$0.settled && $0.parentId == nil }.count,
            stale: stale,
            empty: false
        )
    }
}

struct StatusWidgetView: View {
    var entry: StatusEntry
    var family: WidgetFamily

    private var tight: (sub: Subscription, window: LimitWindow)? { entry.subs.tightest }

    var body: some View {
        switch family {
        case .systemMedium: medium
        case .accessoryRectangular: rectangular
        case .accessoryCircular: circular
        case .accessoryInline: Text("\(entry.needs) need you")
        default: small
        }
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                LogiosMark(size: 18)
                Spacer()
                if entry.stale { Circle().fill(Palette.warn).frame(width: 6, height: 6) }
            }
            Spacer(minLength: 6)
            Text("\(entry.needs)")
                .font(.system(size: 40, weight: .medium)).monospacedDigit()
                .foregroundStyle(Palette.t1)
                .minimumScaleFactor(0.6)
                .contentTransition(.numericText(value: Double(entry.needs)))
            Text(entry.needs == 1 ? "needs you" : "need you").font(.subheadline).foregroundStyle(Palette.t3)
            Spacer(minLength: 8)
            if let t = tight { LimitLine(sub: t.sub, window: t.window, compact: true) }
        }
    }

    private var medium: some View {
        HStack(alignment: .top, spacing: 18) {
            VStack(alignment: .leading, spacing: 0) {
                LogiosMark(size: 18)
                Spacer(minLength: 6)
                Text("\(entry.needs)")
                    .font(.system(size: 38, weight: .medium)).monospacedDigit()
                    .foregroundStyle(Palette.t1)
                Text(entry.needs == 1 ? "needs you" : "need you").font(.subheadline).foregroundStyle(Palette.t3)
                if let top = entry.top {
                    Text(top.title).privacySensitive().font(.caption).foregroundStyle(Palette.t2).lineLimit(2).padding(.top, 6)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 10) {
                ForEach(entry.subs.prefix(3)) { sub in
                    if let w = sub.windows.max(by: { $0.used < $1.used }), !sub.noData {
                        LimitLine(sub: sub, window: w, compact: false)
                    } else {
                        HStack(spacing: 6) {
                            ProviderIcon(provider: sub.provider, color: Color(hex: sub.color), size: 11)
                            Text(sub.name).font(.caption.weight(.medium)).foregroundStyle(Palette.t1)
                            Spacer()
                            Text("No data").font(.caption2).foregroundStyle(Palette.t3)
                        }
                    }
                }
                if entry.subs.isEmpty { Text("No limits").font(.caption).foregroundStyle(Palette.t3) }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 5) {
                LogiosMark(size: 11)
                Text("\(entry.needs) need you").font(.headline)
            }
            if let t = tight {
                Text("\(t.sub.name) \(t.window.label.lowercased()) \(Fmt.percent(t.window.left)) left").font(.caption)
                Gauge(value: t.window.left) { EmptyView() }.gaugeStyle(.accessoryLinearCapacity)
            } else if entry.running > 0 {
                Text("\(entry.running) running").font(.caption)
            }
        }
    }

    private var circular: some View {
        Group {
            if let t = tight {
                Gauge(value: t.window.left) {
                    Text(t.sub.name.prefix(1))
                } currentValueLabel: {
                    Text("\(Int((t.window.left * 100).rounded()))").monospacedDigit()
                }
                .gaugeStyle(.accessoryCircularCapacity)
            } else {
                ZStack {
                    AccessoryWidgetBackground()
                    Text("\(entry.needs)").font(.title3.weight(.medium)).monospacedDigit()
                }
            }
        }
    }
}

private struct LimitLine: View {
    var sub: Subscription
    var window: LimitWindow
    var compact: Bool

    var body: some View {
        let left = window.left
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                ProviderIcon(provider: sub.provider, color: Color(hex: sub.color), size: 11)
                Text(sub.name).font(.caption.weight(.medium)).foregroundStyle(Palette.t1).lineLimit(1)
                Spacer(minLength: 2)
                Text("\(Fmt.percent(left)) left").font(.caption).monospacedDigit().foregroundStyle(Tone.limit(window.used).color)
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Palette.fill)
                    Capsule().fill(Tone.limit(window.used).color).frame(width: max(left > 0 ? 3 : 0, g.size.width * left))
                }
            }
            .frame(height: 3)
            if !compact, window.resetsAt > 0 {
                Text(window.used >= 1 ? "Limit reached · resets \(Fmt.when(window.resetsAt))" : "\(window.label) · resets \(Fmt.when(window.resetsAt))")
                    .font(.caption2).foregroundStyle(window.used >= 1 ? Palette.bad : Palette.t3)
                    .lineLimit(1)
            }
        }
    }
}
