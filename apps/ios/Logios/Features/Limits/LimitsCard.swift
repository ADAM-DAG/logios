import SwiftUI

/// "Am I about to run out?" at a glance. Shared by Home and Code.
struct LimitsCard: View {
    @Environment(AppStore.self) private var store
    @State private var managing = false

    var body: some View {
        let active = store.subscriptions.filter { !$0.isPaused }
        Card {
            CardHeader(title: "Limits") {
                if !store.subscriptions.isEmpty {
                    HeaderLink(title: "Manage") { managing = true }
                }
            }
            .padding(.bottom, 14)

            if store.subscriptions.isEmpty {
                Text("No subscriptions yet").font(.subheadline).foregroundStyle(Palette.t3)
            } else if active.isEmpty {
                Text("All subscriptions are paused").font(.subheadline).foregroundStyle(Palette.t3)
            } else {
                VStack(alignment: .leading, spacing: 18) {
                    ForEach(active) { sub in
                        SubscriptionLimits(sub: sub)
                            .transition(.opacity.combined(with: .move(edge: .top)))
                    }
                }
                .animation(Motion.smooth, value: active.map(\.id))
            }
        }
        .sheet(isPresented: $managing) {
            ManageSubscriptions()
                .presentationDetents([.medium, .large])
        }
    }
}

private struct SubscriptionLimits: View {
    var sub: Subscription

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { ctx in
            let now = ctx.date.timeIntervalSince1970 * 1000
            let single = !sub.noData && sub.windows.count == 1 ? sub.windows.first : nil
            let stale = !sub.noData && (sub.checkedAt.map { now - $0 > 15 * 60_000 } ?? false)

            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    ProviderIcon(provider: sub.provider, color: Color(hex: sub.color), size: 15)
                    Text(sub.name).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1)
                    Text(sub.plan).font(.subheadline).foregroundStyle(Palette.t3).lineLimit(1)
                    Spacer(minLength: 6)
                    if stale, let at = sub.checkedAt {
                        Text("\(Fmt.ago(at, now: now)) ago").font(.caption2).monospacedDigit().foregroundStyle(Palette.t3)
                    }
                    if let w = single { Left(window: w) }
                    if sub.noData { Text("No usage data yet").font(.footnote).foregroundStyle(Palette.t3) }
                }
                if !sub.noData {
                    if sub.windows.isEmpty {
                        Text("No limits tracked").font(.caption).foregroundStyle(Palette.t3).padding(.leading, 17).padding(.top, 4)
                    } else {
                        VStack(alignment: .leading, spacing: 14) {
                            ForEach(sub.windows) { w in
                                WindowRow(w: w, single: single != nil, resets: sub.resets, now: now)
                            }
                        }
                        .padding(.leading, 17)
                        .padding(.top, 10)
                    }
                }
                if let cost = sub.apiCost, cost > 0 {
                    Text("\(Fmt.apiCost(cost)) at API prices this month")
                        .font(.caption).monospacedDigit()
                        .foregroundStyle(Palette.t3)
                        .padding(.leading, 17)
                        .padding(.top, 10)
                }
            }
        }
    }
}

/// "88% left", coloured as it runs low.
struct Left: View {
    var window: LimitWindow
    var body: some View {
        HStack(spacing: 3) {
            Text(Fmt.percent(window.left)).font(.footnote.weight(.semibold)).monospacedDigit()
                .foregroundStyle(Tone.limit(window.used).color)
                .contentTransition(.numericText(value: window.left))
            Text("left").font(.footnote).foregroundStyle(Palette.t3)
        }
    }
}

struct WindowRow: View {
    var w: LimitWindow
    var single: Bool
    var resets: Int?
    var now: Millis

    var body: some View {
        let pace = Pace(w, now: now)
        let idle = w.resetsAt == 0
        VStack(alignment: .leading, spacing: 7) {
            if !single {
                HStack {
                    Text(w.label).font(.footnote).foregroundStyle(Palette.t2).lineLimit(1)
                    Spacer()
                    Left(window: w)
                }
            }
            // Drains as it's used; the tick marks where it would be if spent evenly.
            Meter(value: w.left, pace: idle ? nil : 1 - pace.elapsed, tone: Tone.limit(w.used))
            LimitFoot(w: w, prefix: single ? "\(w.label) · " : "", resets: resets, now: now)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Under a limit bar: when it resets, or that it's run out or running out.
struct LimitFoot: View {
    var w: LimitWindow
    var prefix = ""
    var resets: Int?
    var now: Millis = .now

    var body: some View {
        content
            .font(.caption)
            .lineLimit(1)
    }

    @ViewBuilder
    private var content: some View {
        let pace = Pace(w, now: now)
        let idle = w.resetsAt == 0
        let single = !prefix.isEmpty
        if w.used >= 1 {
            let spare = (resets ?? 0) > 0 ? " · \(resets!) reset\(resets == 1 ? "" : "s") left" : ""
            HStack(spacing: 4) {
                if single { Text(prefix).foregroundStyle(Palette.t3) }
                Image(systemName: "exclamationmark.triangle").imageScale(.small)
                Text("Limit reached · resets \(Fmt.when(w.resetsAt, now: now))")
                Text(spare).foregroundStyle(Palette.t3)
            }
            .foregroundStyle(Palette.bad)
        } else if idle {
            Text("\(prefix)Not started").foregroundStyle(Palette.t3)
        } else if pace.ahead, let out = pace.runsOutAt {
            HStack(spacing: 4) {
                if single { Text(prefix).foregroundStyle(Palette.t3) }
                Image(systemName: "exclamationmark.triangle").imageScale(.small)
                Text("Ahead of pace · runs out \(Fmt.when(out, now: now))")
            }
            .foregroundStyle(Palette.warn)
        } else {
            Text("\(prefix)Resets \(Fmt.when(w.resetsAt, now: now))").foregroundStyle(Palette.t3)
        }
    }
}

/// Pause or remove a subscription. Plans and usage come from the providers.
struct ManageSubscriptions: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.subscriptions) { sub in
                    HStack(spacing: 10) {
                        ProviderIcon(provider: sub.provider, color: Color(hex: sub.color), size: 17)
                            .opacity(sub.isPaused ? 0.4 : 1)
                        Text(sub.name).foregroundStyle(sub.isPaused ? Palette.t3 : Palette.t1)
                        Text(sub.plan).foregroundStyle(Palette.t3).lineLimit(1)
                        Spacer(minLength: 8)
                        Toggle("Active", isOn: Binding(get: { !sub.isPaused }, set: { store.setPaused(sub.id, !$0) }))
                            .labelsHidden()
                            .tint(Palette.ok)
                    }
                    .swipeActions {
                        Button("Remove", role: .destructive) { store.removeSubscription(sub.id) }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .navigationTitle("Subscriptions")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", systemImage: "checkmark") { dismiss() }
                }
            }
        }
    }
}
