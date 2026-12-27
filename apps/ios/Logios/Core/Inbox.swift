import Foundation

struct Inbox: Decodable, Sendable {
    struct Box: Decodable, Identifiable, Sendable {
        var id: String
        var user: String
        var label: String
    }

    struct Group: Codable, Identifiable, Sendable {
        var id: String
        var name: String
        var accounts: [String]
    }

    var boxes: [Box]
    var groups: [Group]?

    enum Filter: Hashable {
        case project(String), box(String), group(String)
    }

    func updating(_ group: Group, removing: Bool) -> [Group] {
        var list = groups ?? []
        if removing {
            list.removeAll { $0.id == group.id }
        } else if let i = list.firstIndex(where: { $0.id == group.id }) {
            list[i] = group
        } else {
            list.append(group)
        }
        return list
    }

    func includes(_ mail: Mail, in filter: Filter?) -> Bool {
        switch filter {
        case nil: true
        case .project(let name): mail.project == name
        case .box(let id): mail.account == id
        case .group(let id):
            groups?.first { $0.id == id }?.accounts.contains(mail.account ?? "") == true
        }
    }

    func name(_ filter: Filter?) -> String? {
        switch filter {
        case nil: nil
        case .project(let name): name
        case .box(let id): boxes.first { $0.id == id }?.user
        case .group(let id): groups?.first { $0.id == id }?.name
        }
    }
}
