import Charts
import SwiftUI

/// The Code tab: its own stack around the code overview.
struct CodeView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        @Bindable var store = store
        NavigationStack(path: $store.codePath) {
            CodeContent().routes()
        }
    }
}

/// Code, in two halves like a system segmented screen: Threads (what the
/// agents are doing and what waits on him) and Usage (limits, tokens, projects).
struct CodeContent: View {
    @Environment(AppStore.self) private var store
    /// Set when pushed somewhere else; the tab's own copy follows the store.
    var initial: CodeSection? = nil
    @State private var picked: CodeSection?

    var body: some View {
        let section = initial == nil ? store.codeSection : (picked ?? initial!)
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    OfflineBanner()
                    switch section {
                    case .threads:
                        ThreadsSummary { id in withAnimation(Motion.smooth) { proxy.scrollTo(id, anchor: .top) } }
                        ThreadGroups()
                    case .usage:
                        LimitsCard().id("limits")
                        ActivityCard().id("activity")
                        ProjectsCard()
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 24)
                .id(section)
                .transition(.opacity)
            }
            .scrollIndicators(.hidden)
        }
        .background(Palette.bg)
        .refreshable { await store.refresh() }
        .navigationTitle("Code")
        .toolbarTitleDisplayMode(.inlineLarge)
        .safeAreaInset(edge: .top, spacing: 0) { picker(section).background(Palette.bg) }
    }

    private func picker(_ section: CodeSection) -> some View {
        let waiting = store.waitingThreads.count
        return Picker("Section", selection: Binding(get: { section }, set: { new in
            Haptics.selection()
            withAnimation(.easeOut(duration: 0.18)) {
                if initial == nil { store.codeSection = new } else { picked = new }
            }
        })) {
            Text(waiting > 0 ? "Threads \(waiting)" : "Threads").tag(CodeSection.threads)
            Text("Usage").tag(CodeSection.usage)
        }
        .pickerStyle(.segmented)
        .padding(.horizontal, 16)
        .padding(.top, 4)
        .padding(.bottom, 8)
    }
}

/// Counts for the Threads half; each jumps to its group.
private struct ThreadsSummary: View {
    @Environment(AppStore.self) private var store
    var jump: (String) -> Void

    var body: some View {
        let waiting = store.waitingThreads.count
        let running = store.runningThreads
        let top = running.filter { $0.parentId == nil }.count
        let subs = running.count - top
        StatusLine(items: [
            StatusItem(id: "waiting", value: waiting, label: "waiting on you", warn: waiting > 0) { jump("waiting") },
            StatusItem(id: "running", value: top, label: subs > 0 ? "running, \(subs) sub-agent\(subs == 1 ? "" : "s")" : "running") { jump("running") },
            StatusItem(id: "settled", value: store.settledTotal, label: "settled") { jump("finished") },
        ])
    }
}

// MARK: - Activity

/// Tokens (or what they'd cost at API prices) per provider and threads started
/// per day, sharing one range toggle.
private struct ActivityCard: View {
    enum Metric: String, CaseIterable { case tokens = "Tokens", cost = "API cost" }

    @Environment(AppStore.self) private var store
    @State private var range = 14
    @State private var metric = Metric.tokens

    var body: some View {
        let days = Array(store.usage.suffix(range))
        let series = ProviderSeries.from(store.usage, subs: store.subscriptions)
        let hasCost = store.usage.contains { $0.cost != nil }
        let showCost = hasCost && metric == .cost
        let tokenTotal = days.map(\.total).reduce(0, +)
        let costTotal = days.map(\.costTotal).reduce(0, +)
        let started = days.map(\.threadsStarted).reduce(0, +)
        let n = Double(max(1, days.count))

        Card {
            HStack {
                Text("Activity").font(.title3.weight(.semibold)).foregroundStyle(Palette.t1)
                Spacer()
                Picker("Range", selection: $range) {
                    Text("7 days").tag(7)
                    Text("14 days").tag(14)
                }
                .pickerStyle(.segmented)
                .frame(width: 168)
                .onChange(of: range) { _, _ in Haptics.selection() }
            }
            SourceNote(id: .t3).padding(.top, 8)

            ChartHead(
                title: showCost ? Metric.cost.rawValue : Metric.tokens.rawValue,
                figure: showCost ? Fmt.apiCost(costTotal) : Fmt.tokens(tokenTotal),
                value: showCost ? costTotal : tokenTotal,
                rate: showCost ? "\(Fmt.apiCost(costTotal / n)) a day" : "\(Fmt.tokens(tokenTotal / n)) a day",
                switcher: hasCost ? $metric : nil
            ) {
                if series.count >= 1 { Legend(series: series) }
            }
            .padding(.top, 18)
            Group {
                if showCost {
                    DayBars(days: days, series: series, value: { d, s in d.cost?[s.id] ?? 0 }, format: Fmt.apiCostShort, readout: { d in Fmt.apiCost(d.costTotal) })
                } else {
                    DayBars(days: days, series: series, value: { d, s in d.tokens[s.id] ?? 0 }, format: Fmt.tokens, readout: { d in
                        d.cost == nil ? Fmt.tokens(d.total) : "\(Fmt.tokens(d.total)) · \(Fmt.apiCost(d.costTotal))"
                    })
                }
            }
            .id(showCost)
            .transition(.opacity)
            .padding(.top, 14)

            ChartHead(title: "Threads started", figure: "\(started)", value: Double(started), rate: "\(Int((Double(started) / n).rounded())) a day") { EmptyView() }
                .padding(.top, 28)
            DayBars(days: days, series: [Series(id: "started", name: "Started", color: .white.opacity(0.88))], value: { d, _ in Double(d.threadsStarted) }, format: { String(Int($0)) })
                .padding(.top, 14)
        }
        .animation(Motion.smooth, value: metric)
    }
}

private struct ChartHead<Aside: View>: View {
    var title: String
    var figure: String
    var value: Double
    var rate: String
    /// When set, the title is a menu that switches what the chart shows.
    var switcher: Binding<ActivityCard.Metric>? = nil
    @ViewBuilder var aside: () -> Aside

    var body: some View {
        HStack(alignment: .bottom) {
            VStack(alignment: .leading, spacing: 2) {
                if let switcher {
                    Menu {
                        Picker("Show", selection: switcher) {
                            ForEach(ActivityCard.Metric.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(title).font(.subheadline)
                            Image(systemName: "chevron.up.chevron.down").font(.caption2.weight(.semibold))
                        }
                        .foregroundStyle(Palette.t2)
                        .contentShape(Rectangle())
                    }
                    .onChange(of: switcher.wrappedValue) { _, _ in Haptics.selection() }
                    .accessibilityLabel("Show \(title)")
                } else {
                    Text(title).font(.subheadline).foregroundStyle(Palette.t2)
                }
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(figure).font(.system(.title, weight: .medium)).monospacedDigit().foregroundStyle(Palette.t1)
                        .contentTransition(.numericText(value: value))
                    Text(rate).font(.subheadline).monospacedDigit().foregroundStyle(Palette.t3)
                }
            }
            Spacer(minLength: 8)
            aside().padding(.bottom, 6)
        }
        .animation(Motion.smooth, value: value)
    }
}

/// Plain solid bars per day, stacked by series. Grows from the baseline.
private struct DayBars: View {
    var days: [UsageDay]
    var series: [Series]
    var value: (UsageDay, Series) -> Double
    var format: (Double) -> String
    /// The picked day's figure; defaults to the formatted total.
    var readout: ((UsageDay) -> String)? = nil
    @State private var grown = false
    @State private var picked: Date?

    private struct Point: Identifiable {
        var id: String
        var date: Date
        var series: String
        var value: Double
    }

    var body: some View {
        let points = days.flatMap { d in series.map { s in Point(id: "\(d.date)-\(s.id)", date: d.date.date, series: s.name, value: value(d, s)) } }
        let maxTotal = days.map { d in series.map { value(d, $0) }.reduce(0, +) }.max() ?? 0
        let ticks = Self.ticks(maxTotal)
        let first = days.first?.date.date
        let mid = days.count > 2 ? days[days.count / 2].date.date : nil
        let last = days.last?.date.date

        Chart(points) { p in
            BarMark(
                x: .value("Day", p.date, unit: .day),
                y: .value("Value", grown ? p.value : 0),
                width: .ratio(0.56)
            )
            .foregroundStyle(by: .value("Series", p.series))
            .clipShape(UnevenRoundedRectangle(topLeadingRadius: 2, topTrailingRadius: 2))
            .opacity(picked == nil || Calendar.current.isDate(p.date, inSameDayAs: picked!) ? 1 : 0.35)
        }
        .chartForegroundStyleScale(domain: series.map(\.name), range: series.map(\.color))
        .chartLegend(.hidden)
        .chartYScale(domain: 0...(ticks.last ?? 1))
        .chartYAxis {
            AxisMarks(position: .leading, values: ticks) { v in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(Palette.line)
                AxisValueLabel {
                    if let d = v.as(Double.self) { Text(d == 0 ? "0" : format(d)).font(.caption2).foregroundStyle(Palette.t4) }
                }
            }
        }
        .chartXAxis {
            AxisMarks(values: [first, mid, last].compactMap { $0 }) { v in
                AxisValueLabel(anchor: .top) {
                    if let d = v.as(Date.self) {
                        Text(Calendar.current.isDateInToday(d) ? "Today" : Fmt.dayLabel(d.timeIntervalSince1970 * 1000))
                            .font(.caption2).foregroundStyle(Palette.t4)
                    }
                }
            }
        }
        .chartXSelection(value: $picked)
        .overlay(alignment: .topTrailing) {
            if let picked, let day = days.first(where: { Calendar.current.isDate($0.date.date, inSameDayAs: picked) }) {
                let total = series.map { value(day, $0) }.reduce(0, +)
                Text("\(Calendar.current.isDateInToday(picked) ? "Today" : Fmt.dayLabel(day.date)) · \(readout?(day) ?? format(total))")
                    .font(.caption.weight(.medium)).monospacedDigit()
                    .foregroundStyle(Palette.t1)
                    .padding(.horizontal, 8).padding(.vertical, 4)
                    .background(Palette.raise2, in: Capsule())
                    .offset(y: -8)
            }
        }
        .frame(height: 150)
        .onAppear { withAnimation(Motion.data.delay(0.1)) { grown = true } }
        .onChange(of: picked) { _, v in if v != nil { Haptics.selection() } }
        .animation(Motion.data, value: days.map(\.date))
    }

    /// 0, half and a round top that clears the highest bar.
    static func ticks(_ maxV: Double) -> [Double] {
        guard maxV > 0 else { return [0, 1] }
        let mag = pow(10, floor(log10(maxV)))
        let steps = [1, 2, 3, 4, 6, 8, 10].map { $0 * mag }
        let top = steps.first { $0 >= maxV } ?? maxV
        return [0, top / 2, top]
    }
}

// MARK: - Projects

private struct ProjectsCard: View {
    @Environment(AppStore.self) private var store
    @State private var grown = false

    var body: some View {
        let items = store.projects.sorted { $0.tokens > $1.tokens }
        let top = items.first?.tokens ?? 1
        Card {
            CardHeader(title: "Tokens by project").padding(.bottom, 12)
            if items.isEmpty {
                Text("No usage yet.").font(.subheadline).foregroundStyle(Palette.t3)
            }
            VStack(spacing: 12) {
                ForEach(Array(items.enumerated()), id: \.element.project) { i, p in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(p.project).font(.subheadline).foregroundStyle(Palette.t2).lineLimit(1)
                            Spacer()
                            Text(Fmt.tokens(p.tokens)).font(.subheadline).monospacedDigit().foregroundStyle(Palette.t1)
                        }
                        GeometryReader { g in
                            Capsule().fill(Color.white.opacity(i == 0 ? 0.88 : 0.5))
                                .frame(width: max(3, g.size.width * p.tokens / top * (grown ? 1 : 0)))
                                .animation(Motion.data.delay(0.08 + Double(i) * 0.04), value: grown)
                        }
                        .frame(height: 4)
                    }
                }
            }
        }
        .onAppear { grown = true }
    }
}

// MARK: - Thread groups

private struct ThreadGroups: View {
    @Environment(AppStore.self) private var store
    @State private var showAll = false

    var body: some View {
        let quiet = store.source(.t3) != nil ? "T3 Code isn't reporting." : nil
        let running = store.runningThreads
        let top = running.filter { $0.parentId == nil }
        let subs = running.filter { $0.parentId != nil }
        let topIds = Set(top.map(\.id))
        let orphans = Dictionary(grouping: subs.filter { !topIds.contains($0.parentId!) }, by: { $0.parentId! })
        let finished = store.finishedThreads
        let shown = showAll ? finished : Array(finished.prefix(5))

        VStack(spacing: 14) {
            if !store.waitingThreads.isEmpty {
                ThreadGroupCard(title: "Waiting on you", count: "\(store.waitingThreads.count)") {
                    ForEach(store.waitingThreads) { t in ThreadLine(thread: t) }
                }
                .id("waiting")
            }

            ThreadGroupCard(title: "Running", count: subs.isEmpty ? "\(top.count)" : "\(top.count) + \(subs.count) sub-agents") {
                ForEach(top) { t in
                    ThreadLine(thread: t)
                    ForEach(subs.filter { $0.parentId == t.id }) { s in ThreadLine(thread: s, depth: 1) }
                }
                ForEach(orphans.keys.sorted(), id: \.self) { pid in
                    ForEach(orphans[pid] ?? []) { s in ThreadLine(thread: s, depth: 1) }
                }
                if top.isEmpty && orphans.isEmpty { Empty(text: quiet ?? "Nothing running.") }
            }
            .id("running")

            ThreadGroupCard(title: "Finished, not settled", count: "\(finished.count)") {
                ForEach(shown) { t in ThreadLine(thread: t) }
                if finished.count > shown.count || showAll && finished.count > 5 {
                    Button {
                        withAnimation(Motion.smooth) { showAll.toggle() }
                    } label: {
                        HStack {
                            Text(showAll ? "Show fewer" : "Show \(finished.count - shown.count) more").font(.footnote).foregroundStyle(Palette.t3)
                            Spacer()
                        }
                        .padding(.horizontal, 18).frame(height: 42)
                    }
                    .buttonStyle(RowStyle())
                }
                if finished.isEmpty { Empty(text: quiet ?? "All settled.") }
            }
            .id("finished")
        }
        .animation(Motion.smooth, value: store.openThreads.map(\.id))
    }

    private struct ThreadGroupCard<Content: View>: View {
        var title: String
        var count: String
        @ViewBuilder var content: () -> Content
        var body: some View {
            Card(padded: false) {
                CardHeader(title: title, count: count)
                    .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 6)
                content()
                Spacer().frame(height: 8)
            }
        }
    }

    private struct Empty: View {
        var text: String
        var body: some View {
            Text(text).font(.subheadline).foregroundStyle(Palette.t3)
                .padding(.horizontal, 18).frame(height: 36, alignment: .leading)
        }
    }
}

/// One thread in detail, as a native grouped list, with the way into T3 Code.
struct ThreadDetail: View {
    @Environment(AppStore.self) private var store
    var id: String

    var body: some View {
        Group {
            if let t = store.threads.first(where: { $0.id == id }) {
                List {
                    Section {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack(spacing: 8) {
                                ThreadStatusIcon(status: t.status)
                                Text(t.status == .waiting ? "Waiting on you" : t.status == .running ? "Running" : "Finished")
                                    .font(.subheadline)
                                    .foregroundStyle(t.status == .waiting ? Palette.warn : Palette.t2)
                            }
                            Text(t.title).font(.title2.weight(.semibold)).foregroundStyle(Palette.t1)
                            if let note = t.note { Text(note).font(.subheadline).foregroundStyle(Palette.t2) }
                        }
                        .padding(.vertical, 6)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 8, trailing: 4))
                    }
                    Section {
                        LabeledContent("Project", value: t.project)
                        if let m = store.machine(t.machine) { LabeledContent("Machine", value: m.name) }
                        LabeledContent("Model", value: t.model)
                        if t.tokens > 0 { LabeledContent("Tokens", value: Fmt.tokens(t.tokens)) }
                        if let pr = t.pr { LabeledContent("Pull request", value: "#\(pr)") }
                    }
                    Section {
                        LabeledContent("Started", value: Fmt.exact(t.startedAt))
                        LabeledContent("Last activity", value: Fmt.agoText(t.updatedAt))
                    }
                    if let url = t.url.flatMap(URL.init(string:)) {
                        Section {
                            Link(destination: url) {
                                Label("Open in T3 Code", systemImage: "arrow.up.forward.app")
                            }
                            .foregroundStyle(Palette.t1)
                        }
                    }
                }
                .scrollContentBackground(.hidden)
            } else {
                ContentUnavailableView("Thread settled", systemImage: "checkmark.circle")
            }
        }
        .background(Palette.bg)
        .navigationTitle("Thread")
        .navigationBarTitleDisplayMode(.inline)
    }
}
