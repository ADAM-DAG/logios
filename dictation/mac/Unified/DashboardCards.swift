import Foundation

// Persist fixed Home cards separately for the companion and each installed stack.
struct DashboardCards: Codable, Equatable {
  var order: [String]
  var hidden: [String]

  static let columns = [
    "Main": ["Briefing", "Queue", "Connections", "Threads", "Services", "Quick note"],
    "Side": ["Monitoring", "Machines", "Shortcuts", "Limits", "Usage", "Inbox"],
  ]

  func save(_ column: String, host: String?, defaults: UserDefaults) -> Bool {
    guard let cards = Self.columns[column],
      Set(order) == Set(cards), order.count == cards.count,
      Set(hidden).isSubset(of: cards),
      hidden.count == Set(hidden).count,
      let data = try? JSONEncoder().encode(self)
    else { return false }
    defaults.set(data, forKey: Self.key(column, host))
    return true
  }

  static func load(host: String?, defaults: UserDefaults) -> [String: DashboardCards] {
    var layouts: [String: DashboardCards] = [:]
    for column in columns.keys {
      if let data = defaults.data(forKey: key(column, host)) {
        layouts[column] = try? JSONDecoder().decode(Self.self, from: data)
      }
    }
    return layouts
  }

  private static func key(_ column: String, _ host: String?) -> String {
    "homeCards." + column + "." + (host.map { "stack." + $0 } ?? "companion")
  }
}
