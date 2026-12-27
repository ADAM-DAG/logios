import Foundation

// Compile with Shared/{Models,PhoneInvitation}.swift and Logios/Core/{ChatMail,ChatStreamStatus,Inbox}.swift.
@main
struct Contracts {
    static func main() throws {
        let origin = "https://lab.example.ts.net:8444"
        let code = String(repeating: "a", count: 64)
        let payload = "logios-pair:1|\(origin)|\(code)"
        precondition(PhoneInvitation(payload)?.server.absoluteString == origin)
        precondition(PhoneInvitation(payload)?.code == code)
        for bad in ["http://lab.example.ts.net:8444", "https://lab.example.ts.net:443",
                    "https://user@lab.example.ts.net:8444", "https://lab.example.ts.net.evil.org:8444",
                    origin + "/login", origin + "?query", origin + "#fragment"] {
            precondition(PhoneInvitation("logios-pair:1|\(bad)|\(code)") == nil)
        }
        precondition(PhoneInvitation(String(payload.dropLast())) == nil)
        precondition(PhoneInvitation(payload + "|extra") == nil)
        for status in [408, 429, 500, 502, 503, 504] { precondition(ChatStreamStatus.canResume(status)) }
        for status in [400, 401, 403, 404, 409] { precondition(!ChatStreamStatus.canResume(status)) }
        let decoder = JSONDecoder()
        let snapshot = try decoder.decode(Snapshot.self, from: Data(#"""
        {
          "generatedAt":1,"handled":[],"threads":[],"usage":[],"projects":[],"machines":[],"subscriptions":[],
          "mails":[{"id":"m","account":"work","from":"Noor","address":"noor@example.org","subject":"Hello",
                    "receivedAt":1,"summary":"Plan","bucket":"needs","state":"open","project":"Studio"}],
          "drafts":[
            {"id":"1","kind":"new","to":"a@example.org","cc":"","bcc":"","files":[],"subject":"New","text":"Hi","base":"b","at":1},
            {"id":"2","kind":"reply","conversation":"m","to":"a@example.org","cc":["b@example.org"],"subject":"Old","text":"Hi","base":"b","at":2},
            {"id":"3","kind":"new","to":"a@example.org","cc":"b@example.org, c@example.org","bcc":"d@example.org","files":[{"name":"plan.pdf"}],"subject":"More","text":"Hi","base":"b","at":3}
          ]
        }
        """#.utf8))
        let drafts = snapshot.drafts!
        precondition(drafts[0].conversation == nil && !drafts[0].needsMac)
        precondition(drafts[1].cc?.addresses == ["b@example.org"] && drafts[1].needsMac)
        precondition(drafts[2].cc?.addresses.count == 2 && drafts[2].hasFiles && drafts[2].needsMac)
        var formatted = drafts[0]
        formatted.formatting = "html"
        precondition(formatted.needsMac)
        let inbox = try decoder.decode(Inbox.self, from: Data(#"""
        {"boxes":[{"id":"work","user":"me@example.org","label":"Studio"}],
         "groups":[{"id":"g","name":"Studio","accounts":["work"]}]}
        """#.utf8))
        let mail = snapshot.mails[0]
        precondition(inbox.includes(mail, in: .group("g")) && inbox.includes(mail, in: .box("work")))
        precondition(!inbox.includes(mail, in: .group("gone")) && !inbox.includes(mail, in: .box("other")))
        precondition(inbox.includes(mail, in: nil) && inbox.includes(mail, in: .project("Studio")))
        let edit = Inbox.Group(id: "g", name: "Team", accounts: ["work"])
        precondition(inbox.updating(edit, removing: false).map(\.name) == ["Team"])
        precondition(inbox.updating(edit, removing: true).isEmpty)
        let second = Inbox.Group(id: "new", name: "Other", accounts: ["work"])
        precondition(inbox.updating(second, removing: false).map(\.id) == ["g", "new"])
        var review = try decoder.decode(ChatMail.self, from: Data(#"""
        {"confirm":true,"statusAction":"Mark done","results":[{"subject":"Hello","from":"Noor","sent":false}],"drafts":[{"id":"m"}]}
        """#.utf8))
        precondition(review.approvalTitle == "Mark done" && review.drafts?.first?.id == "m")
        review.results = []
        precondition(review.approvalTitle == nil)
        review.statusAction = nil
        precondition(review.approvalTitle == "Allow once")
        review.confirm = false
        precondition(review.approvalTitle == nil)
        print("Pairing, snapshot, drafts, inbox filters and Hermes review checks passed")
    }
}
