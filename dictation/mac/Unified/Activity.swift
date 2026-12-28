import Charts
import SwiftUI

struct UsageChart: View {
  let days: [Payload]
  var body: some View {
    let count = days.flatMap { $0["tokens"].fields.values }.reduce(0.0) { $0 + $1.value }
    if count > 0 {
      Text(count.formatted(.number.notation(.compactName))).font(.title2.monospacedDigit())
      Chart(days, id: \.selfDate) { day in
        ForEach(day["tokens"].fields.keys.sorted(), id: \.self) { key in
          BarMark(
            x: .value("Date", day["date"].date, unit: .day),
            y: .value("Tokens", day["tokens"][key].value)
          )
          .foregroundStyle(by: .value("Provider", key))
        }
      }.frame(height: 155)
    } else {
      Text("No usage reported yet.").foregroundStyle(.secondary)
    }
  }
}
extension Payload { fileprivate var selfDate: Double { self["date"].value } }

struct CodeView: View {
  @Bindable var board: NativeBoard
  @State private var query = ""
  @State private var provider = ""
  @State private var days = 14
  var snapshot: Payload { board.snapshot }
  var threads: [Payload] { snapshot["threads"].list }
  var filtered: [Payload] {
    threads.filter { thread in
      (provider.isEmpty || thread["provider"].text == provider)
        && (query.isEmpty
          || (thread.title + " " + thread["project"].text).localizedCaseInsensitiveContains(query))
    }
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 16) {
        HStack {
          Text("Code").font(.title.bold())
          Spacer()
          Button("Plans & limits") { board.plans = true }.boardAction()
        }
        if !snapshot["sources"]["t3"]["ok"].flag {
          Label(
            snapshot["sources"]["t3"]["message"].text.or(
              "T3 Code isn’t reporting on this dashboard."), systemImage: "exclamationmark.circle"
          ).foregroundStyle(.secondary)
        }
        if !threads.isEmpty {
          HStack(spacing: 16) {
            Label("\(snapshot["startedToday"].int) started today", systemImage: "calendar")
            Label(
              "\(threads.filter { $0["status"] == "running" }.count) running",
              systemImage: "play.circle")
            Label("\(snapshot["settledTotal"].int) settled", systemImage: "checkmark.circle")
          }.foregroundStyle(.secondary).font(.callout).monospacedDigit()
        }
        ViewThatFits(in: .horizontal) {
          HStack(alignment: .top, spacing: 16) {
            activity.frame(minWidth: 305)
            projects.frame(minWidth: 290)
          }
          VStack(spacing: 16) {
            activity
            projects
          }
        }
        HStack {
          BoardSearch("Search threads and projects", text: $query)
          Picker("Provider", selection: $provider) {
            Text("All").tag("")
            ForEach(
              Set(threads.map { $0["provider"].text }.filter { !$0.isEmpty }).sorted(), id: \.self
            ) { Text($0) }
          }.labelsHidden().fixedSize().accessibilityLabel("Provider").buttonBorderShape(.capsule)
        }
        if filtered.isEmpty {
          ContentUnavailableView(
            threads.isEmpty ? "No threads yet" : "No matching threads",
            systemImage: "chevron.left.forwardslash.chevron.right"
          )
          .frame(maxWidth: .infinity)
        }
        ForEach(["waiting", "running", "finished", "settled"], id: \.self) { status in
          let group = filtered.filter {
            ($0["settled"].flag ? "settled" : $0["status"].text) == status
          }
          if !group.isEmpty {
            BoardCard(
              "\(status.capitalized) · \(group.count)", status == "waiting" ? "clock" : "terminal"
            ) {
              LazyVStack(spacing: 16) {
                ForEach(group, id: \.id) { row in
                  BoardRow(
                    title: row.title,
                    detail: [
                      row.projectLabel, row["machine"].text, row["model"].text, row["note"].text,
                    ].filter { !$0.isEmpty }.joined(separator: " · "), value: row["updatedAt"].when
                  ) { board.thread = row }
                }
              }
            }
          }
        }
      }.padding(22).frame(maxWidth: 1120)
    }.boardSheet(
      isPresented: Binding(get: { board.thread != nil }, set: { if !$0 { board.thread = nil } })
    ) {
      if let row = board.thread { details(row) }
    }
  }
  private var activity: some View {
    BoardCard("Activity", "chart.bar") {
      HStack(spacing: 1) {
        ForEach([7, 14], id: \.self) { period in
          Button("\(period) days") { days = period }
            .buttonStyle(ToolButtonStyle(inset: 10, active: days == period))
            .selectionTab(period, active: days == period)
        }
      }.slidingSelection(days)
        .accessibilityElement(children: .contain).accessibilityLabel("Period")
      UsageChart(days: Array(snapshot["usage"].list.suffix(days)))
    }
  }
  private var projects: some View {
    VStack(spacing: 14) {
      BoardCard("Projects", "folder") {
        let projects = snapshot["projects"].list
        if projects.isEmpty { Text("No project usage reported.").foregroundStyle(.secondary) }
        ForEach(projects.prefix(8), id: \.projectLabel) { item in
          BoardRow(
            title: item.projectLabel,
            value: item["tokens"].value.formatted(.number.notation(.compactName))
          ) { query = item.projectLabel }
        }
      }
      if !snapshot["subscriptions"].list.isEmpty {
        BoardCard("Usage limits", "gauge.with.dots.needle.67percent") {
          ForEach(snapshot["subscriptions"].list, id: \.id) { sub in LimitSummary(sub: sub) }
        }
      }
    }
  }
  func details(_ row: Payload) -> some View {
    VStack(alignment: .leading, spacing: 14) {
      Text(row.title).font(.title2.bold()).textSelection(.enabled)
      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          ForEach(["project", "machine", "provider", "model", "status", "note"], id: \.self) {
            key in
            if !row[key].text.isEmpty { LabeledContent(key.capitalized, value: row[key].text) }
          }
          LabeledContent("Started", value: row["startedAt"].when)
          LabeledContent("Updated", value: row["updatedAt"].when)
          LabeledContent("Tokens", value: row["tokens"].int.formatted())
          ForEach(
            threads.filter { $0.id == row["parentId"].text || $0["parentId"].text == row.id },
            id: \.id
          ) { other in
            BoardRow(
              title: other.title,
              detail: other.id == row["parentId"].text ? "Parent thread" : "Subthread"
            ) { board.thread = other }
          }
        }
      }
      HStack {
        if !row["url"].text.isEmpty {
          Button("Open in T3 Code", systemImage: "arrow.up.right") { board.open(row["url"].text) }
        }
        Spacer()
        Button("Done") { board.thread = nil }.keyboardShortcut(.cancelAction)
      }
    }.padding(22).frame(width: 450, height: 395)
  }
}
extension Payload { fileprivate var projectLabel: String { self["project"].text } }

struct FleetView: View {
  @Bindable var board: NativeBoard
  @State private var query = ""
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 16) {
        HStack {
          Text("Machines").font(.title.bold())
          Spacer()
          Button("Connect & share…") { board.settings(.machines) }.boardAction()
        }
        BoardSearch("Find a device", text: $query)
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 310), spacing: 16)], spacing: 16) {
          ForEach(
            board.snapshot["machines"].list.filter {
              query.isEmpty || ($0.title + $0["ip"].text).localizedCaseInsensitiveContains(query)
            }, id: \.id
          ) { m in
            BoardCard(
              m.title,
              m["kind"] == "phone"
                ? "iphone" : m["kind"] == "server" ? "server.rack" : "laptopcomputer"
            ) {
              HStack {
                HealthDot(up: m["online"].flag)
                Text(m["online"].flag ? "Online" : "Last seen " + m["lastSeen"].when)
                Spacer()
                Text(m["os"].text)
              }.foregroundStyle(.secondary)
              if m["stats"] != .null { resources(m["stats"]) }
              BoardRow(title: m["ip"].text.or("Details"), value: m["connection"].text) {
                board.machine = m
              }
            }
          }
        }
        if !board.snapshot["sources"]["tailscale"]["ok"].flag {
          Text("Tailscale isn’t reporting.").foregroundStyle(.secondary)
        }
      }.padding(22).frame(maxWidth: 1180)
    }.boardSheet(
      isPresented: Binding(get: { board.machine != nil }, set: { if !$0 { board.machine = nil } })
    ) {
      if let m = board.machine { details(m) }
    }
  }
  func resources(_ stats: Payload) -> some View {
    VStack(spacing: 12) {
      if stats["cpuFraction"] != .null {
        let cpu = min(1, max(0, stats["cpuFraction"].value))
        ProgressView(value: cpu) {
          Text("CPU")
        } currentValueLabel: {
          Text(cpu.formatted(.percent.precision(.fractionLength(1))))
        }
      }
      ForEach(["mem", "disk"], id: \.self) { key in
        let used = stats[key + "Used"]
        let total = stats[key + "Total"]
        if total.value > 0 {
          ProgressView(value: min(1, max(0, used.value / total.value))) {
            Text(key == "mem" ? "Memory" : "Disk")
          } currentValueLabel: {
            Text(used.bytes + " / " + total.bytes)
          }
        }
      }
    }.tint(.white.opacity(0.8))
  }
  func details(_ m: Payload) -> some View {
    let stats = m["stats"]
    return VStack(alignment: .leading, spacing: 14) {
      HStack {
        Text(m.title).font(.title2.bold())
        Spacer()
        Button("Done") { board.machine = nil }.keyboardShortcut(.cancelAction)
      }
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          if stats != .null {
            resources(stats)
            LabeledContent("Cores", value: String(stats["cores"].int))
            LabeledContent(
              "Uptime",
              value: Duration.seconds(stats["uptimeSec"].int).formatted(
                .units(allowed: [.days, .hours, .minutes], width: .abbreviated)))
            LabeledContent(
              "Load",
              value: stats["load"].list.map {
                $0.value.formatted(.number.precision(.fractionLength(2)))
              }.joined(separator: " · "))
            if stats["battery"] != .null {
              LabeledContent("Battery", value: "\(stats["battery"]["percent"].int)%")
            }
            if stats["tempC"] != .null {
              LabeledContent("Temperature", value: "\(stats["tempC"].value) °C")
            }
            LabeledContent("Reported", value: stats["reportedAt"].when)
          }
          ForEach(["os", "ip", "dns", "tailscale", "connection", "relay"], id: \.self) { key in
            if !m[key].text.isEmpty {
              LabeledContent(key.capitalized, value: m[key].text).textSelection(.enabled)
            }
          }
          if m["rxBytes"] != .null {
            LabeledContent("Down / up", value: m["rxBytes"].bytes + " / " + m["txBytes"].bytes)
          }
          if m["keyExpiry"] != .null { LabeledContent("Key expiry", value: m["keyExpiry"].when) }
          ForEach(m["services"].list + m["sessions"].list, id: \.id) { item in
            HStack {
              HealthDot(up: ["up", "running"].contains(item["status"].text))
              Text(item.title)
              Text(item["detail"].text).foregroundStyle(.secondary)
              Spacer()
              Text(item["status"].text)
              if !item["url"].text.isEmpty { Button("Open") { board.open(item["url"].text) } }
            }
          }
        }
      }
    }.padding(22).frame(width: 440, height: 430)
  }
}

struct LimitSummary: View {
  let sub: Payload
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack {
        Text(sub.title)
        Spacer()
        Text(sub["plan"].text).foregroundStyle(.secondary)
      }
      if sub["paused"].flag {
        Text("Paused")
      } else if !sub["connected"].flag {
        Text("No live readings").font(.caption).foregroundStyle(.secondary)
      } else {
        ForEach(sub["windows"].list, id: \.id) { w in
          ProgressView(value: min(1, max(w["used"].value, 0))) {
            Text(w.title)
          } currentValueLabel: {
            Text(w["used"].value.formatted(.percent) + " · " + w["resetsAt"].when)
          }
        }
      }
    }
  }
}

struct PlanEditor: View {
  let board: NativeBoard
  @Environment(\.dismiss) var dismiss
  @State private var items = [Payload]()
  @State private var draft: Payload = .null
  @State private var price = ""
  @State private var error = ""
  @State private var busy = false
  let presets: [(String, String, Int, [Int])] = [
    ("Claude", "Pro", 20, [5, 168]), ("Claude", "Max 5×", 100, [5, 168]),
    ("Claude", "Max 20×", 200, [5, 168]),
    ("Gemini", "Antigravity", 0, [5]), ("Gemini", "AI Pro", 20, [24]),
    ("Gemini", "AI Ultra", 250, [24]),
    ("ChatGPT", "Plus", 20, [5, 168]), ("ChatGPT", "Pro", 200, [5, 168]),
    ("Cursor", "Pro", 20, [720]), ("Cursor", "Ultra", 200, [720]),
    ("Copilot", "Pro", 10, [720]), ("Copilot", "Pro+", 39, [720]), ("Custom", "", 0, [720]),
  ]
  let intervals = [5: "Session", 24: "Daily", 168: "Weekly", 720: "Monthly"]
  var body: some View {
    VStack(alignment: .leading, spacing: 15) {
      HStack {
        Text("Plans & limits").font(.title2.bold())
        Spacer()
        Menu("Add plan") {
          ForEach(presets.indices, id: \.self) { i in
            let preset = presets[i]
            Button(preset.0 + " " + preset.1) {
              draft = [
                "id": .string(newID()), "name": .string(preset.0 == "Custom" ? "" : preset.0),
                "plan": .string(preset.1),
                "provider": .string(
                  preset.0 == "Custom" ? "custom:" + newID() : preset.0.lowercased()),
                "color": "#00a888", "windows": .array(preset.3.map(window)),
              ]
              price = preset.2 > 0 ? String(preset.2) : ""
            }
          }
        }.fixedSize()
      }
      ScrollView {
        VStack(alignment: .leading, spacing: 12) {
          if draft != .null {
            editor
          } else if items.isEmpty {
            ContentUnavailableView(
              "No plans yet", systemImage: "gauge.with.dots.needle.67percent",
              description: Text("Add a plan to track its monthly price and reset periods."))
          }
          ForEach(items, id: \.id) { sub in
            LimitSummary(sub: sub)
            if sub["detected"].flag {
              Text("Detected by T3 Code").foregroundStyle(.secondary)
            } else {
              HStack {
                if sub["price"] != .null { Text(sub["price"].value.formatted() + " / month") }
                Spacer()
                Button("Edit") {
                  draft = sub
                  price = sub["price"] == .null ? "" : String(sub["price"].value)
                }
                Button("Remove") { items.removeAll { $0.id == sub.id } }
              }
            }
            Divider()
          }
        }
      }
      if !error.isEmpty { Text(error).foregroundStyle(.orange) }
      HStack {
        Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
        Spacer()
        Button("Save plans") {
          busy = true
          Task {
            defer { busy = false }
            do {
              try await board.api.call("subscriptions", "PUT", .array(items))
              board.snapshot["subscriptions"] = .array(items)
              dismiss()
            } catch { self.error = error.localizedDescription }
          }
        }.disabled(draft != .null)
      }
    }.disabled(busy).padding(20).frame(width: 450, height: 455).onAppear {
      items = board.snapshot["subscriptions"].list
    }
  }
  func window(_ hours: Int) -> Payload {
    [
      "id": .string(newID()), "label": .string(intervals[hours] ?? ""),
      "hours": .number(Double(hours)), "used": .number(0),
      "resetsAt": .number((Date.now.timeIntervalSince1970 + Double(hours) * 3600) * 1000),
    ]
  }
  var editor: some View {
    VStack(alignment: .leading) {
      TextField(
        "Provider", text: Binding(get: { draft["name"].text }, set: { draft["name"] = .string($0) })
      )
      TextField(
        "Plan", text: Binding(get: { draft["plan"].text }, set: { draft["plan"] = .string($0) }))
      TextField("Monthly price", text: $price)
      Toggle(
        "Paused", isOn: Binding(get: { draft["paused"].flag }, set: { draft["paused"] = .bool($0) })
      )
      ForEach(intervals.keys.sorted(), id: \.self) { h in
        Toggle(
          intervals[h] ?? "",
          isOn: Binding(
            get: { draft["windows"].list.contains { $0["hours"].int == h } },
            set: { enabled in
              draft["windows"] = .array(
                draft["windows"].list.filter { $0["hours"].int != h } + (enabled ? [window(h)] : [])
              )
            }))
      }
      HStack {
        Button("Cancel edits") { draft = .null }
        Button("Apply") {
          if !price.boardTrim.isEmpty {
            guard let amount = Double(price.boardTrim.replacingOccurrences(of: ",", with: ".")),
              amount.isFinite, amount >= 0
            else {
              error = "Enter a monthly price or leave the field blank."
              return
            }
            draft["price"] = .number(amount)
          } else {
            draft["price"] = .null
          }
          error = ""
          items.removeAll { $0.id == draft.id }
          items.append(draft)
          draft = .null
        }.disabled(draft["name"].text.boardTrim.isEmpty || draft["windows"].list.isEmpty)
      }
    }
  }
}
