import Foundation
import SwiftUI

struct HermesCatalog: Decodable, Sendable {
  let provider: String
  let current: String
  let models: [String]

  static func request(host: String, archive: URL, home: URL, change: [String] = []) throws -> Self {
    guard StackInstall.validHost(host), change.isEmpty || change.count == 3 else {
      throw AppFailure.generationFailed
    }
    let task = Process()
    task.executableURL = URL(fileURLWithPath: try StackInstall.python())
    task.arguments = ["-I", "-B", "-c", """
      import sys
      sys.path.insert(0,sys.argv[1])
      from installer.hermes_models import launch
      launch(*sys.argv[2:])
      """, archive.path, host] + change
    try StackInstall.configure(task, host: host, home: home)
    let pipe = Pipe()
    task.standardOutput = pipe
    try task.run()
    var result = Data()
    while true {
      let chunk = pipe.fileHandleForReading.availableData
      if chunk.isEmpty { break }
      guard result.count + chunk.count <= 200_000 else {
        task.terminate()
        throw AppFailure.generationFailed
      }
      result.append(chunk)
    }
    task.waitUntilExit()
    guard task.terminationStatus == 0 else { throw AppFailure.generationFailed }
    let catalog = try JSONDecoder().decode(Self.self, from: result)
    let names = [catalog.current, catalog.provider] + catalog.models
    guard !catalog.models.isEmpty, catalog.models.count <= 1024,
      Set(catalog.models).count == catalog.models.count,
      names.allSatisfy({ $0.wholeMatch(of: /[a-zA-Z0-9._:\/+\-]{1,160}/) != nil }),
      change.isEmpty || (catalog.provider == change[0] && catalog.current == change[2])
    else { throw AppFailure.generationFailed }
    return catalog
  }
}

struct HermesModels: View {
  let host: String
  let archive: URL
  let home: URL
  @State private var catalog: HermesCatalog?
  @State private var search = ""
  @State private var selected = ""
  @State private var busy = false
  @State private var message = ""
  @State private var confirming = false

  var body: some View {
    Section("Provider on \(host)") {
      if let catalog {
        LabeledContent("Provider", value: catalog.provider)
        LabeledContent("Current model", value: catalog.current)
      }
      if busy {
        HStack {
          ProgressView().controlSize(.small)
          Text(catalog == nil ? "Loading models…" : "Applying model and restarting Hermes…")
        }
      } else {
        HStack {
          Text(message.isEmpty ? "Used by all tasks routed to Hermes on this server." : message)
            .foregroundStyle(.secondary)
          Spacer()
          Button("Refresh") { Task { await load() } }
        }
      }
    }
    .task(id: host) { await load() }
    if let catalog {
      let matches = catalog.models.filter { search.isEmpty || $0.localizedCaseInsensitiveContains(search) }
      Section("Choose a model") {
        TextField("Search \(catalog.models.count) models", text: $search)
          .textFieldStyle(.roundedBorder)
        if matches.isEmpty {
          Text("No matching models. Try another name.").foregroundStyle(.secondary)
        } else {
          ScrollView {
            LazyVStack(spacing: 2) {
              ForEach(matches, id: \.self) { model in
                Button {
                  selected = model
                } label: {
                  HStack {
                    Image(systemName: selected == model ? "checkmark.circle.fill" : "circle")
                    Text(model).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    if model == catalog.current { Text("Current").foregroundStyle(.secondary) }
                  }
                  .padding(8).contentShape(Rectangle())
                  .background(.white.opacity(selected == model ? 0.1 : 0), in: RoundedRectangle(cornerRadius: 8))
                }.buttonStyle(.plain).help(model)
              }
            }
          }.frame(height: 220)
        }
        HStack {
          Text("Catalog availability and pricing depend on your provider.")
            .font(.callout).foregroundStyle(.secondary)
          Spacer()
          Button("Use model…") { confirming = true }
            .disabled(selected == catalog.current || !matches.contains(selected))
            .buttonStyle(.borderedProminent)
        }
      }
      .disabled(busy)
      .alert("Use \(selected) on \(host)?", isPresented: $confirming) {
        Button("Cancel", role: .cancel) {}
        Button("Switch and restart") { Task { await load([catalog.provider, catalog.current, selected]) } }
      } message: {
        Text("This restarts Hermes and can interrupt active requests. Chat and other tasks using Hermes will use the new model. Provider charges may apply.")
      }
    }
  }

  @MainActor private func load(_ change: [String] = []) async {
    guard !busy else { return }
    busy = true
    if change.isEmpty { catalog = nil }
    let (host, archive, home) = (self.host, self.archive, self.home)
    do {
      let result = try await Task.detached {
        try HermesCatalog.request(host: host, archive: archive, home: home, change: change)
      }.value
      catalog = result
      selected = result.current
      search = ""
      message = change.isEmpty ? "" : "Model saved. Hermes restarted."
    } catch {
      catalog = nil
      message = change.isEmpty
        ? "Couldn’t load the catalog. Check the server connection and sign in to a Hermes provider under Services."
        : "Couldn’t verify the change. Refresh to check the model and confirm Hermes is running."
    }
    busy = false
  }
}
