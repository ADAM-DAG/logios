import ActivityKit
import SwiftUI
import WidgetKit

@main
struct LogiosWidgets: WidgetBundle {
    var body: some Widget {
        LogiosStatusWidget()
        HermesWidget()
        HermesLiveActivity()
    }
}

// MARK: - Timeline

struct StatusProvider: TimelineProvider {
    func placeholder(in context: Context) -> StatusEntry { .placeholder }

    func getSnapshot(in context: Context, completion: @escaping @Sendable (StatusEntry) -> Void) {
        completion(Shared.cachedSnapshot().map { entry($0, stale: false) } ?? .placeholder)
    }

    func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<StatusEntry>) -> Void) {
        Task {
            let e: StatusEntry
            let pairing = Pairing()
            if let snap = Shared.cachedSnapshot(pairing: pairing, maxAge: 90) {
                e = entry(snap, stale: false)
            } else if let snap = try? await Shared.fetchSnapshot(pairing: pairing, timeout: 12) {
                Shared.saveSnapshot(snap, pairing: pairing)
                e = entry(snap, stale: false)
            } else if let cached = Shared.cachedSnapshot(pairing: pairing) {
                e = entry(cached, stale: true)
            } else {
                e = StatusEntry(date: .now, needs: 0, top: nil, subs: [], running: 0, stale: true, empty: true)
            }
            completion(Timeline(entries: [e], policy: .after(.now.addingTimeInterval(15 * 60))))
        }
    }

    private func entry(_ s: Snapshot, stale: Bool) -> StatusEntry { StatusEntry(s, stale: stale) }
}

// MARK: - Widget

struct LogiosStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LogiosStatus", provider: StatusProvider()) { entry in
            StatusFamilyView(entry: entry)
                .containerBackground(Color.black, for: .widget)
                .widgetURL(URL(string: "logios://home"))
        }
        .configurationDisplayName("Logios")
        .description("What needs you and how much of your AI limits is left.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

struct StatusFamilyView: View {
    @Environment(\.widgetFamily) private var family
    var entry: StatusEntry
    var body: some View { StatusWidgetView(entry: entry, family: family) }
}

// MARK: - Live Activity

struct HermesLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: HermesActivityAttributes.self) { context in
            // The system's own background: the same glass as a notification.
            LockScreenHermes(context: context)
                .activityBackgroundTint(.clear)
                .widgetURL(context.attributes.replyURL)
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        LogiosMark(size: 16)
                        Text("Hermes").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.t1)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    HermesClock(context: context, font: .subheadline)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HermesBody(context: context, previewLines: s.done ? 3 : 2)
                        .padding(.horizontal, 4)
                        .padding(.top, 2)
                }
            } compactLeading: {
                LogiosMark(size: 14)
            } compactTrailing: {
                if s.done {
                    Image(systemName: s.symbol).foregroundStyle(s.tint)
                } else {
                    Text(context.attributes.startedAt, style: .timer)
                        .font(.caption2).monospacedDigit()
                        .frame(width: 36)
                }
            } minimal: {
                LogiosMark(size: 13)
            }
            .widgetURL(context.attributes.replyURL)
            .keylineTint(.white)
        }
    }
}

private struct LockScreenHermes: View {
    var context: ActivityViewContext<HermesActivityAttributes>

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                LogiosMark(size: 16, color: .primary)
                Text("Hermes").font(.subheadline.weight(.semibold)).foregroundStyle(.primary)
                Spacer()
                HermesClock(context: context, font: .caption)
            }
            HermesBody(context: context, previewLines: context.state.done ? 3 : 2)
        }
        .padding(16)
    }
}

/// Time running, or how it ended.
private struct HermesClock: View {
    var context: ActivityViewContext<HermesActivityAttributes>
    var font: Font

    var body: some View {
        let s = context.state
        if s.done {
            Label(s.ending, systemImage: s.symbol)
                .labelStyle(.titleAndIcon)
                .font(font.weight(.medium))
                .foregroundStyle(s.tint)
        } else {
            Text(context.attributes.startedAt, style: .timer)
                .font(font).monospacedDigit().foregroundStyle(.tertiary)
                .multilineTextAlignment(.trailing)
                .frame(width: 56, alignment: .trailing)
        }
    }
}

/// Show progress only, even if an older board sends the reply in its update.
private struct HermesBody: View {
    var context: ActivityViewContext<HermesActivityAttributes>
    var previewLines: Int

    var body: some View {
        let s = context.state
        let a = context.attributes
        VStack(alignment: .leading, spacing: 8) {
            if s.done {
                Text(s.failed ? "Hermes couldn't finish." : (s.stopped == true ? "Stopped before it answered." : "Reply ready."))
                    .font(.subheadline)
                    .foregroundStyle(.primary)
                    .lineLimit(previewLines)
            } else {
                HStack(spacing: 8) {
                    Image(systemName: s.stepSymbol)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .frame(width: 16)
                    Text(s.stepLabel)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                }
            }

            HStack(alignment: .center, spacing: 8) {
                Text(facts(s))
                    .font(.caption)
                    .monospacedDigit()
                    .foregroundStyle(.tertiary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if !s.done, let id = a.runId, let scope = a.scope {
                    Button(intent: StopHermesIntent(runId: id, scope: scope)) {
                        Image(systemName: "stop.fill")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.background)
                            .frame(width: 28, height: 28)
                            .background(.primary, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Stop")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func facts(_ s: HermesActivityAttributes.ContentState) -> String {
        guard let n = s.steps, n > 0 else { return "Hermes" }
        return n == 1 ? "1 step" : "\(n) steps"
    }
}

extension HermesActivityAttributes {
    /// Opens the chat this reply belongs to.
    var replyURL: URL? { URL(string: runId.map { "logios://hermes/\($0)" } ?? "logios://hermes") }
}

extension HermesActivityAttributes.ContentState {
    var stepLabel: String {
        activity == "Writing" ? "Writing" : "Thinking"
    }

    var stepSymbol: String { activity == "Writing" ? "text.cursor" : "ellipsis" }
    var ending: String { failed ? "Failed" : stopped == true ? "Stopped" : "Done" }
    var symbol: String { failed ? "exclamationmark.triangle" : stopped == true ? "stop.circle" : "checkmark" }
    var tint: Color { failed ? Palette.warn : stopped == true ? Color.secondary : Palette.ok }
}
