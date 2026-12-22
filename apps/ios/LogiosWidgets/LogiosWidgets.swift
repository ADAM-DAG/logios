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
            if let (snap, data) = try? await Shared.fetchSnapshot(timeout: 12) {
                Shared.saveSnapshot(data)
                e = entry(snap, stale: false)
            } else if let cached = Shared.cachedSnapshot() {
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

/// What he asked, what Hermes is doing and the reply so far; the answer once done.
private struct HermesBody: View {
    var context: ActivityViewContext<HermesActivityAttributes>
    var previewLines: Int

    var body: some View {
        let s = context.state
        let a = context.attributes
        VStack(alignment: .leading, spacing: 8) {
            Text(a.prompt)
                .font(.caption)
                .foregroundStyle(.tertiary)
                .lineLimit(1)

            if s.done {
                Text(s.failed ? "Hermes couldn't finish." : s.preview.isEmpty ? (s.stopped == true ? "Stopped before it answered." : "Reply ready.") : s.preview)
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
                if !s.preview.isEmpty {
                    Text(s.preview)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(previewLines)
                }
            }

            HStack(alignment: .center, spacing: 8) {
                Text(facts(s, a))
                    .font(.caption)
                    .monospacedDigit()
                    .foregroundStyle(.tertiary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if !s.done, let id = a.runId {
                    Button(intent: StopHermesIntent(runId: id)) {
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

    /// "3 steps · Opus 5.5 · High"
    private func facts(_ s: HermesActivityAttributes.ContentState, _ a: HermesActivityAttributes) -> String {
        var parts: [String] = []
        if let n = s.steps, n > 0 { parts.append(n == 1 ? "1 step" : "\(n) steps") }
        if let m = a.model { parts.append(m) }
        return parts.isEmpty ? "Hermes" : parts.joined(separator: " · ")
    }
}

extension HermesActivityAttributes {
    /// Opens the chat this reply belongs to.
    var replyURL: URL? { URL(string: runId.map { "logios://hermes/\($0)" } ?? "logios://hermes") }
}

extension HermesActivityAttributes.ContentState {
    var stepLabel: String {
        if let a = activity, !a.isEmpty { return a }
        return preview.isEmpty ? "Thinking" : "Writing"
    }

    /// One icon per kind of step; the board sends the tool's name.
    var stepSymbol: String {
        if activity == nil || activity?.isEmpty == true { return preview.isEmpty ? "ellipsis" : "text.cursor" }
        switch tool ?? "" {
        case "terminal": return "terminal"
        case "execute_code": return "chevron.left.forwardslash.chevron.right"
        case "read_file": return "doc.text"
        case "write_file", "patch": return "pencil"
        case "search_files": return "magnifyingglass"
        case "web_search", "web_extract": return "globe"
        case "skill_view", "skills_list": return "book"
        case "memory": return "brain"
        case "todo": return "checklist"
        case "delegate_task": return "person.2"
        default: return "gearshape"
        }
    }

    var ending: String { failed ? "Failed" : stopped == true ? "Stopped" : "Done" }
    var symbol: String { failed ? "exclamationmark.triangle" : stopped == true ? "stop.circle" : "checkmark" }
    var tint: Color { failed ? Palette.warn : stopped == true ? Color.secondary : Palette.ok }
}
