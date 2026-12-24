import SwiftUI

/// The Machines tab: its own stack around the machines overview.
struct MachinesView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        @Bindable var store = store
        NavigationStack(path: $store.machinesPath) {
            MachinesContent().routes()
        }
    }
}

/// Machines: the tailnet at a glance, your server and the Mac in detail.
struct MachinesContent: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let primary = store.machines.filter(\.primary).sorted { ($0.isSelf ? 0 : 1) < ($1.isSelf ? 0 : 1) }
        let others = store.machines.filter { !$0.primary }

        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                OfflineBanner()
                TailnetLine().rise(0)
                ForEach(Array(primary.enumerated()), id: \.element.id) { i, m in
                    MachineCard(machine: m).rise(i + 1)
                }
                if !others.isEmpty {
                    OtherDevices(machines: others).rise(primary.count + 1)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 4)
            .padding(.bottom, 24)
        }
        .scrollIndicators(.hidden)
        .background(Palette.bg)
        .refreshable { await store.refresh() }
        .navigationTitle("Machines")
        .toolbarTitleDisplayMode(.inlineLarge)
    }
}

private struct TailnetLine: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let state = Self.state(store)
        let online = store.machines.filter(\.online).count
        HStack(spacing: 10) {
            Dot(color: state.color, size: 7)
            Text(state.text).font(.subheadline.weight(.medium)).foregroundStyle(Palette.t1)
            Rectangle().fill(Palette.line2).frame(width: 1, height: 12)
            Text("\(online) of \(store.machines.count) devices online").font(.subheadline).monospacedDigit().foregroundStyle(Palette.t2)
            Spacer()
        }
        .frame(minHeight: 30)
    }

    static func state(_ store: AppStore) -> (text: String, color: Color) {
        if store.source(.tailscale) != nil { return ("Can't reach Tailscale", Palette.warn) }
        let primary = store.machines.filter(\.primary)
        let off = primary.filter { !$0.online }
        if !off.isEmpty && off.count == primary.count { return (off.count == 1 ? "\(off[0].name) is offline" : "Both machines offline", Palette.bad) }
        if let first = off.first { return ("\(first.name) is offline", Palette.warn) }
        let down = primary.flatMap { m in (m.services ?? []).filter { $0.status == .down }.map { (s: $0, m: m) } }
        if down.count == 1 { return ("\(down[0].s.name) is down on \(down[0].m.name)", Palette.warn) }
        if down.count > 1 { return ("\(down.count) services down", Palette.warn) }
        if store.machines.isEmpty { return ("No devices", Palette.t4) }
        return ("All good", Palette.ok)
    }
}

struct DeviceIcon: View {
    var kind: Machine.Kind
    var color: Color = Palette.t3
    var body: some View {
        Image(systemName: Self.symbol(kind))
            .font(.system(size: 15))
            .foregroundStyle(color)
            .frame(width: 20)
    }
    static func symbol(_ kind: Machine.Kind) -> String {
        switch kind {
        case .server: "server.rack"
        case .laptop: "laptopcomputer"
        case .phone: "iphone"
        case .other: "desktopcomputer"
        }
    }
}

private func connectionText(_ m: Machine) -> String? {
    if m.isSelf { return "This machine" }
    guard m.online else { return nil }
    switch m.connection {
    case "direct": return "Direct"
    case "relay": return m.relay.map { "Relayed via \($0)" } ?? "Relayed"
    case "idle": return "Idle"
    default: return nil
    }
}

private struct MachineCard: View {
    @Environment(AppStore.self) private var store
    var machine: Machine

    var body: some View {
        let m = machine
        let frozen = !m.online
        let sessions = (m.sessions ?? []).sorted { Self.rank($0.status) < Self.rank($1.status) || (Self.rank($0.status) == Self.rank($1.status) && $0.since > $1.since) }
        let services = (m.services ?? []).sorted { ($0.status == .down ? 0 : 1) < ($1.status == .down ? 0 : 1) }
        let down = services.filter { $0.status == .down }.count

        Card(padded: false) {
            NavigationLink(value: Route.machine(m.id)) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 10) {
                        DeviceIcon(kind: m.kind)
                        Text(m.name).font(.title3.weight(.semibold)).foregroundStyle(Palette.t1).lineLimit(1)
                        Text(m.os).font(.subheadline).foregroundStyle(Palette.t3)
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.forward").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.t4)
                    }
                    HStack(spacing: 10) {
                        Dot(color: m.online ? Palette.ok : Palette.t4, size: 6)
                        Text(m.online ? "Online" : m.lastSeen.map { "Last seen \(Fmt.agoText($0))" } ?? "Offline")
                            .font(.subheadline).foregroundStyle(m.online ? Palette.t2 : Palette.t3)
                        if let conn = connectionText(m) {
                            Rectangle().fill(Palette.line2).frame(width: 1, height: 12)
                            Text(conn).font(.subheadline).foregroundStyle(Palette.t2)
                        }
                        if m.online, m.rxBytes != nil || m.txBytes != nil {
                            HStack(spacing: 6) {
                                Label(Fmt.bytes(m.rxBytes ?? 0), systemImage: "arrow.down")
                                Label(Fmt.bytes(m.txBytes ?? 0), systemImage: "arrow.up")
                            }
                            .labelStyle(TightLabel())
                            .font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
                        }
                        Spacer(minLength: 0)
                    }
                }
                .padding(.horizontal, 18).padding(.vertical, 16)
            }
            .buttonStyle(RowStyle())

            Divider().overlay(Palette.line)
            VStack(alignment: .leading, spacing: 0) {
                if let s = m.stats {
                    let reportedAt = m.online ? s.reportedAt : min(s.reportedAt, m.lastSeen ?? s.reportedAt)
                    let stale = frozen || Millis.now - reportedAt > 3 * 60_000
                    if stale {
                        Text("Last reported \(Fmt.agoText(reportedAt))").font(.footnote).monospacedDigit()
                            .foregroundStyle(frozen ? Palette.t3 : Palette.warn).padding(.bottom, 12)
                    }
                    Vitals(s: s).opacity(stale ? 0.5 : 1)
                } else {
                    Text(frozen ? "Not reporting while offline" : "Not reporting").font(.subheadline).foregroundStyle(Palette.t3)
                }
            }
            .padding(18)

            Divider().overlay(Palette.line)
            Section(title: "Sessions", count: sessions.count, note: nil) {
                if sessions.isEmpty {
                    Quiet(text: frozen ? "Unknown while offline" : "No active sessions")
                } else {
                    ForEach(sessions) { s in SessionRow(s: s, frozen: frozen) }
                }
            }
            .opacity(frozen ? 0.5 : 1)

            Divider().overlay(Palette.line)
            Section(title: "Services", count: services.count, note: frozen ? nil : down > 0 ? ("\(down) down", Palette.bad) : services.isEmpty ? nil : ("All up", Palette.t3)) {
                if services.isEmpty {
                    Quiet(text: "No services reported")
                } else {
                    ForEach(services) { svc in ServiceRow(svc: svc, frozen: frozen) }
                }
            }
            .opacity(frozen ? 0.5 : 1)
        }
    }

    static func rank(_ s: MachineSession.Status) -> Int { s == .running ? 0 : s == .waiting ? 1 : 2 }

    private struct Section<Content: View>: View {
        var title: String
        var count: Int
        var note: (String, Color)?
        @ViewBuilder var content: () -> Content
        var body: some View {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.t1)
                    if count > 0 { Text("\(count)").font(.subheadline).monospacedDigit().foregroundStyle(Palette.t3) }
                    Spacer()
                    if let note { Text(note.0).font(.footnote).foregroundStyle(note.1) }
                }
                .padding(.horizontal, 18).padding(.top, 14).padding(.bottom, 4)
                content()
                Spacer().frame(height: 8)
            }
        }
    }

    private struct Quiet: View {
        var text: String
        var body: some View {
            Text(text).font(.subheadline).foregroundStyle(Palette.t3).padding(.horizontal, 18).frame(height: 38)
        }
    }
}

struct TightLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 2) { configuration.icon.imageScale(.small); configuration.title }
    }
}

/// CPU, memory and disk as three meters, then uptime, battery and temperature.
struct Vitals: View {
    var s: MachineStats

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top, spacing: 16) {
                Vital(label: "CPU", value: s.cpu, detail: "\(Int(s.cores)) cores, load \(String(format: "%.2f", s.load.first ?? 0))")
                Vital(label: "Memory", value: s.memory, detail: Fmt.usedOf(s.memUsed, s.memTotal))
                Vital(label: "Disk", value: s.disk, detail: Fmt.usedOf(s.diskUsed, s.diskTotal))
            }
            HStack(alignment: .top, spacing: 16) {
                Fact(label: "Uptime") { Text(Fmt.uptime(s.uptimeSec)) }
                if let b = s.battery {
                    Fact(label: "Battery") {
                        let status = b.charging ? (b.percent >= 100 ? "on power" : "charging") : "on battery"
                        let color = b.percent <= 20 && !b.charging ? Palette.warn : Palette.t3
                        Text("\(Int(b.percent))% \(Text(status).foregroundStyle(color))")
                    }
                } else {
                    Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                }
                if let t = s.tempC {
                    Fact(label: "Temperature") {
                        Text("\(Int(t.rounded())) °C").foregroundStyle(t >= 90 ? Palette.bad : t >= 80 ? Palette.warn : Palette.t1)
                    }
                } else {
                    Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                }
            }
        }
    }

    private struct Vital: View {
        var label: String
        var value: Double
        var detail: String
        var body: some View {
            VStack(alignment: .leading, spacing: 7) {
                HStack(alignment: .firstTextBaseline) {
                    Text(label).font(.footnote).foregroundStyle(Palette.t2)
                    Spacer(minLength: 2)
                    Text(Fmt.percent(value)).font(.footnote.weight(.medium)).monospacedDigit().foregroundStyle(Tone.vital(value).color)
                }
                Meter(value: value, tone: Tone.vital(value))
                Text(detail).font(.caption2).monospacedDigit().foregroundStyle(Palette.t3).lineLimit(1).minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private struct Fact<V: View>: View {
        var label: String
        @ViewBuilder var value: () -> V
        var body: some View {
            VStack(alignment: .leading, spacing: 3) {
                Text(label).font(.caption).foregroundStyle(Palette.t3)
                value().font(.subheadline).monospacedDigit().foregroundStyle(Palette.t1).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct RowLink<Content: View>: View {
    @Environment(\.openURL) private var openURL
    var url: String?
    @ViewBuilder var content: () -> Content

    var body: some View {
        if let url = url.flatMap(URL.init(string:)) {
            Button { openURL(url) } label: {
                HStack(spacing: 12) {
                    content()
                    Image(systemName: "arrow.up.forward").font(.caption.weight(.semibold)).foregroundStyle(Palette.t4)
                }
                .padding(.horizontal, 18).frame(minHeight: 44)
            }
            .buttonStyle(RowStyle())
        } else {
            HStack(spacing: 12) { content() }
                .padding(.horizontal, 18).frame(minHeight: 44)
        }
    }
}

private struct ServiceRow: View {
    var svc: Service
    var frozen: Bool

    var body: some View {
        let unknown = svc.status == .unknown || frozen
        RowLink(url: svc.url) {
            Dot(color: unknown ? Palette.t4 : svc.status == .down ? Palette.bad : Palette.ok, size: 6).frame(width: 16)
            VStack(alignment: .leading, spacing: 1) {
                Text(svc.name).font(.subheadline).foregroundStyle(Palette.t1).lineLimit(1)
                if let d = svc.detail { Text(d).font(.caption).foregroundStyle(Palette.t3).lineLimit(1) }
            }
            Spacer(minLength: 6)
            if !frozen {
                if svc.status == .down { Text("Down").font(.footnote).foregroundStyle(Palette.bad) }
                else if svc.status == .unknown { Text("Unknown").font(.footnote).foregroundStyle(Palette.t3) }
                else if let ms = svc.latencyMs { Text("\(Int(ms)) ms").font(.footnote).monospacedDigit().foregroundStyle(Palette.t3) }
            }
        }
    }
}

private struct SessionRow: View {
    var s: MachineSession
    var frozen: Bool

    var body: some View {
        let idle = s.status == .idle || frozen
        RowLink(url: s.url) {
            Group {
                switch s.kind {
                case .hermes: LogiosMark(size: 13, color: Palette.t2)
                case .t3: Image(systemName: "terminal").font(.system(size: 12)).foregroundStyle(Palette.t3)
                case .ssh: Image(systemName: "network").font(.system(size: 12)).foregroundStyle(Palette.t3)
                }
            }
            .frame(width: 16)
            VStack(alignment: .leading, spacing: 1) {
                Text(s.title).font(.subheadline).foregroundStyle(idle ? Palette.t2 : Palette.t1).lineLimit(1)
                if let d = s.detail { Text(d).font(.caption).foregroundStyle(Palette.t3).lineLimit(1) }
            }
            .padding(.vertical, 6)
            Spacer(minLength: 6)
            if !frozen && s.status == .running { Spinner(size: 11) }
            if !frozen && s.status == .waiting {
                HStack(spacing: 5) { Dot(color: Palette.warn, size: 6); Text("Waiting") }.font(.footnote).foregroundStyle(Palette.warn)
            }
            Text(Fmt.duration(Millis.now - s.since)).font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
        }
    }
}

/// Phones and other devices on the tailnet: one row each, online first.
private struct OtherDevices: View {
    var machines: [Machine]

    var body: some View {
        let list = machines.sorted {
            ($0.online ? 0 : 1, -($0.lastSeen ?? 0), $0.name) < ($1.online ? 0 : 1, -($1.lastSeen ?? 0), $1.name)
        }
        Card(padded: false) {
            CardHeader(title: "Other devices", count: "\(list.filter(\.online).count) of \(list.count) online")
                .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 6)
            ForEach(list) { m in
                HStack(spacing: 12) {
                    DeviceIcon(kind: m.kind, color: m.online ? Palette.t3 : Palette.t4)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(m.name).font(.subheadline).foregroundStyle(m.online ? Palette.t1 : Palette.t2).lineLimit(1)
                        Text([m.os, m.exitNode == true ? "Exit node" : nil].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(Palette.t3)
                    }
                    Spacer(minLength: 6)
                    if m.online {
                        HStack(spacing: 6) { Dot(color: Palette.ok, size: 6); Text("Online").foregroundStyle(Palette.t2) }.font(.footnote)
                    } else {
                        Text(m.lastSeen.map { "Seen \(Fmt.agoText($0))" } ?? "Offline").font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
                    }
                }
                .padding(.horizontal, 18).frame(minHeight: 50)
                .contextMenu {
                    Button("Copy IP", systemImage: "doc.on.doc") { UIPasteboard.general.string = m.ip }
                }
            }
            Spacer().frame(height: 8)
        }
    }
}

/// Everything Tailscale knows about one machine, as a native grouped list.
struct MachineDetail: View {
    @Environment(AppStore.self) private var store
    var id: String

    var body: some View {
        Group {
            if let m = store.machine(id) {
                List {
                    Section {
                        LabeledContent("Status") {
                            HStack(spacing: 6) {
                                Dot(color: m.online ? Palette.ok : Palette.t4, size: 7)
                                Text(m.online ? "Online" : m.lastSeen.map { "Seen \(Fmt.agoText($0))" } ?? "Offline")
                            }
                        }
                        LabeledContent("System", value: m.os)
                        if let c = connectionText(m) { LabeledContent("Connection", value: c) }
                        if m.rxBytes != nil {
                            LabeledContent("Traffic", value: "\(Fmt.bytes(m.rxBytes ?? 0)) in, \(Fmt.bytes(m.txBytes ?? 0)) out")
                        }
                    }
                    Section("Tailscale") {
                        LabeledContent("Address") {
                            Text(m.ip).monospacedDigit().textSelection(.enabled)
                        }
                        .contextMenu {
                            Button("Copy Address", systemImage: "doc.on.doc") { UIPasteboard.general.string = m.ip }
                        }
                        if let dns = m.dns { LabeledContent("Name") { Text(dns).textSelection(.enabled) } }
                        if let v = m.tailscale { LabeledContent("Version", value: v) }
                        if let k = m.keyExpiry {
                            LabeledContent("Key", value: k <= Millis.now ? "Expired" : "Expires \(Fmt.exact(k))")
                        }
                        if m.exitNode == true { LabeledContent("Exit node", value: "Yes") }
                    }
                    if let s = m.stats {
                        Section("System") {
                            LabeledContent("CPU", value: "\(Fmt.percent(s.cpu)) of \(Int(s.cores)) cores")
                            LabeledContent("Load", value: s.load.map { String(format: "%.2f", $0) }.joined(separator: "  "))
                            LabeledContent("Memory", value: Fmt.usedOf(s.memUsed, s.memTotal))
                            LabeledContent("Disk", value: Fmt.usedOf(s.diskUsed, s.diskTotal))
                            LabeledContent("Up since", value: Fmt.exact(s.reportedAt - s.uptimeSec * 1000))
                            if let b = s.battery {
                                LabeledContent("Battery", value: "\(Int(b.percent))% \(b.charging ? "charging" : "on battery")")
                            }
                            if let t = s.tempC { LabeledContent("Temperature", value: "\(Int(t.rounded())) °C") }
                            LabeledContent("Reported", value: Fmt.agoText(s.reportedAt))
                        }
                    }
                    Section {
                        Button("Copy Address", systemImage: "doc.on.doc") {
                            UIPasteboard.general.string = m.ip
                            Haptics.success()
                            store.show("Address copied")
                        }
                        .foregroundStyle(Palette.t1)
                    }
                }
                .scrollContentBackground(.hidden)
                .navigationTitle(m.name)
            } else {
                ContentUnavailableView("Machine gone", systemImage: "questionmark.circle")
            }
        }
        .background(Palette.bg)
        .navigationBarTitleDisplayMode(.inline)
    }
}
