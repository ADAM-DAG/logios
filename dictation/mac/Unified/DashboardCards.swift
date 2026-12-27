import Foundation

// WebKit's data store is deliberately ephemeral. Keep only the fixed Home
// card identifiers, separately for the companion and each installed stack.
struct DashboardCards: Codable, Equatable {
  let order: [String]
  let hidden: [String]

  static let columns = [
    "Main": ["Briefing", "Queue", "Connections", "Threads", "Services", "Quick note"],
    "Side": ["Monitoring", "Machines", "Shortcuts", "Limits", "Usage", "Inbox"],
  ]

  static func save(_ input: String, host: String?, defaults: UserDefaults) -> Bool {
    guard input.utf8.count <= 512,
      let request = try? JSONDecoder().decode(Request.self, from: Data(input.utf8)),
      let cards = columns[request.column],
      Set(request.layout.order) == Set(cards), request.layout.order.count == cards.count,
      Set(request.layout.hidden).isSubset(of: cards),
      request.layout.hidden.count == Set(request.layout.hidden).count,
      let data = try? JSONEncoder().encode(request.layout)
    else { return false }
    defaults.set(data, forKey: key(request.column, host))
    return true
  }

  static func initial(host: String?, defaults: UserDefaults) -> String {
    var layouts: [String: DashboardCards] = [:]
    for column in columns.keys {
      if let data = defaults.data(forKey: key(column, host)) {
        layouts[column] = try? JSONDecoder().decode(Self.self, from: data)
      }
    }
    guard let json = try? JSONEncoder().encode(layouts) else { return "{}" }
    return String(decoding: json, as: UTF8.self)
  }

  private struct Request: Decodable {
    let column: String
    let layout: DashboardCards
  }

  private static func key(_ column: String, _ host: String?) -> String {
    "homeCards." + column + "." + (host.map { "stack." + $0 } ?? "companion")
  }
}
