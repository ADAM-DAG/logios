import Foundation

// Compile with Shared/{Models,PhoneInvitation,ConnectionPolicy}.swift and Logios/Core/{ChatMail,ChatStreamStatus,Inbox}.swift.
@main
struct Contracts {
    @MainActor static func main() async throws {
        let loads = MailDetailLoads()
        var reads = [String]()
        let preview = loads.request("first") { reads.append("preview") }
        let reader = loads.request("first") { reads.append("duplicate") }
        let other = loads.request("second") { reads.append("other") }
        precondition(preview == reader && preview != other)
        await reader.value
        await other.value
        precondition(reads.sorted() == ["other", "preview"])
        await loads.request("first") { reads.append("retry") }.value
        precondition(reads.last == "retry")
        let queued = loads.request("third") { reads.append("disconnected") }
        loads.cancelAll()
        await queued.value
        precondition(queued.isCancelled && reads.count == 3)

        let origin = "https://lab.example.ts.net:8444"
        let code = String(repeating: "a", count: 64)
        let payload = "logios-pair:1|\(origin)|\(code)"
        precondition(PhoneInvitation(payload)?.server.absoluteString == origin)
        precondition(PhoneInvitation(payload)?.code == code)
        let server = URL(string: origin)!
        precondition(ConnectionPolicy.accepts(server.appending(path: "api/mail/workspace"), server: server))
        precondition(ConnectionPolicy.accepts(URL(string: origin + "/api/snapshot?view=phone")!, server: server))
        for invalid in ["http://lab.example.ts.net:8444/api/snapshot", "https://other.example.ts.net:8444/api/chat",
                        "https://lab.example.ts.net/api/snapshot", "https://user@lab.example.ts.net:8444/api/chat",
                        origin + "/api/../outside", origin + "/api/%2Foutside", origin + "/api/chat#wrong",
                        origin + "/api//login", origin + "/setup"] {
            precondition(!ConnectionPolicy.accepts(URL(string: invalid)!, server: server))
        }
        let scope = ConnectionPolicy.scope(server: server, token: code)
        precondition(scope == ConnectionPolicy.scope(server: server, token: code))
        precondition(scope != ConnectionPolicy.scope(server: server, token: code + "b"))
        precondition(scope != ConnectionPolicy.scope(server: URL(string: "https://other.invalid")!, token: code))
        precondition(ConnectionPolicy.externalLink(URL(string: "https://example.org/learn")!))
        for raw in ["javascript:void(0)", "file:///example", "logios://mail", "https://me@example.org", "data:text/html,hi"] {
            precondition(!ConnectionPolicy.externalLink(URL(string: raw)!))
        }
        for bad in ["http://lab.example.ts.net:8444", "https://lab.example.ts.net:443",
                    "https://user@lab.example.ts.net:8444", "https://lab.example.ts.net.evil.org:8444",
                    origin + "/login", origin + "?query", origin + "#fragment"] {
            precondition(PhoneInvitation("logios-pair:1|\(bad)|\(code)") == nil)
        }
        precondition(PhoneInvitation(String(payload.dropLast())) == nil)
        precondition(PhoneInvitation(payload + "|extra") == nil)
        for status in [408, 429, 500, 502, 503, 504] { precondition(ChatStreamStatus.canResume(status)) }
        for status in [400, 401, 403, 404, 409] { precondition(!ChatStreamStatus.canResume(status)) }
        let models = ["chat", "vision", "other"]
        let images = ["photo1", "photo2"]
        for id: String? in [nil, "", "off", "missing"] {
            precondition(ChatDelivery(photoModel: id, available: models, images: images) == nil)
        }
        for invalid in [[], [""], Array(repeating: "photo", count: 5)] {
            precondition(ChatDelivery(photoModel: "vision", available: models, images: invalid) == nil)
        }
        let photos = ChatDelivery(photoModel: "vision", available: models, images: images)!
        let thumbs = ["small1", "small2"]
        let pinned = ChatDelivery.queued(textModel: "other", thumbnails: thumbs, photos: photos)!
        precondition(pinned.model == "vision" && pinned.images == images)
        // A restored message has thumbnails but no in-memory originals. Never send the caption alone.
        precondition(ChatDelivery.queued(textModel: "chat", thumbnails: thumbs, photos: nil) == nil)
        precondition(ChatDelivery.queued(textModel: "chat", thumbnails: [thumbs[0]], photos: photos) == nil)
        precondition(ChatDelivery.queued(textModel: "chat", thumbnails: nil, photos: photos) == nil)
        let text = ChatDelivery.queued(textModel: "chat", thumbnails: nil, photos: nil)!
        precondition(text.images.isEmpty && text.model == "chat")
        precondition(ChatDelivery(textModel: "").model == nil)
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
        var choices = inbox
        choices.boxes.append(.init(id: "home", user: "me@home.invalid", label: "Personal", sending: true))
        precondition(choices.sender(for: nil)?.id == "home")
        precondition(choices.sender(for: .group("g"))?.id == "work")
        precondition(choices.sender(for: .project("Studio"))?.id == "work")
        precondition(choices.sender(for: .box("work"))?.id == "work")
        precondition(choices.sender(for: .box("removed")) == nil && choices.sender(for: .group("removed")) == nil)
        let message = NewMail(account: "work", to: " a@example.org ", subject: "New ", text: "Hi").normalized
        let encoded = try JSONDecoder().decode([String:String].self, from: JSONEncoder().encode(message))
        precondition(encoded == ["account": "work", "to": "a@example.org", "subject": "New", "text": "Hi"])
        var receipt = drafts[0]
        receipt.id = String(repeating: "a", count: 32)
        receipt.base = String(repeating: "b", count: 64)
        receipt.account = message.account
        receipt.mailbox = "me@example.org"
        precondition(message.matches(receipt, from: "me@example.org"))
        for change in [
            { (d: inout MailDraft) in d.account = "home" }, { $0.to = "other@example.org" },
            { $0.from = "other@example.org" }, { $0.subject += "!" }, { $0.text += "!" },
            { $0.cc = drafts[1].cc }, { $0.bcc = drafts[2].bcc }, { $0.files = drafts[2].files },
            { $0.formatting = "html" }, { $0.kind = .reply }, { $0.base = "" }, { $0.id = "" }
        ] as [(inout MailDraft) -> Void] {
            var changed = receipt
            change(&changed)
            precondition(!message.matches(changed, from: "me@example.org"))
        }
        for address in ["", "a@b,other@b", "a@b;other@b", "a@b\nBcc: other@b", "no-address"] {
            var invalid = message
            invalid.to = address
            precondition(invalid.problem != nil)
            var draft = receipt
            draft.to = address
            precondition(draft.needsMac)
        }
        var source = snapshot.mails[0]
        source.id = receipt.id
        source.mailbox = receipt.mailbox
        source.draft = "Reviewed reply"
        let reply = ReplyReview(source)!
        var saved = receipt
        saved.kind = .reply
        saved.conversation = source.id
        saved.to = source.address
        saved.subject = source.subject
        saved.text = source.draft!
        precondition(reply.matches(saved))
        precondition(!message.matches(saved, from: source.mailbox!))
        let reviewed = DraftReview(draft: saved, text: saved.text)
        for change in [
            { (d: inout MailDraft) in d.account = "home" }, { $0.to = "other@example.org" },
            { $0.mailbox = "another@example.org" }, { $0.from = "other@example.org" },
            { $0.subject += "!" }, { $0.text += "!" }, { $0.kind = .new },
            { $0.conversation = nil }, { $0.id = String(repeating: "1", count: 32) },
            { $0.base = "" }, { $0.cc = drafts[1].cc }, { $0.bcc = drafts[2].bcc },
            { $0.formatting = "rich" }, { $0.attachments = true }
        ] as [(inout MailDraft) -> Void] {
            var changed = saved
            change(&changed)
            precondition(!reply.matches(changed))
            precondition(reviewed != DraftReview(draft: changed, text: saved.text))
        }
        var newer = saved
        newer.base = String(repeating: "c", count: 64)
        precondition(reviewed != DraftReview(draft: newer, text: reviewed.text))
        precondition(reviewed != DraftReview(draft: saved, text: "Later edit"))
        let edited = DraftReview(draft: saved, text: "  An edit  ")
        newer.text = "An edit"
        newer.at += 1
        precondition(edited.acceptsUpdate(newer))
        for change in [
            { (d: inout MailDraft) in d.to = "other@example.org" }, { $0.account = "other" },
            { $0.subject += "!" }, { $0.text = "Old" }, { $0.base = saved.base },
            { $0.base = "" }, { $0.bcc = drafts[2].bcc }, { $0.attachments = true }
        ] as [(inout MailDraft) -> Void] {
            var changed = newer
            change(&changed)
            precondition(!edited.acceptsUpdate(changed))
        }
        source.mailbox = nil
        precondition(ReplyReview(source) == nil)
        source.mailbox = receipt.mailbox
        source.address = ""
        precondition(ReplyReview(source) == nil)
        var invalid = message
        invalid.subject = "Hi\r\nBcc: other@b"
        precondition(invalid.problem != nil)
        invalid = message
        invalid.text = String(repeating: "é", count: 32001)
        precondition(invalid.problem != nil)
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
        try checkWidgetCache()
        print("Pairing, snapshot, on-demand reads, new mail, replies, draft revisions, inbox filters, Hermes review, photo delivery and widget cache checks passed")
    }

    static func checkWidgetCache() throws {
        let files = FileManager.default
        let directory = files.temporaryDirectory.appending(path: "Logios Widget \(UUID())", directoryHint: .isDirectory)
        try files.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? files.removeItem(at: directory) }
        let item = HermesWidgetList.Item(id: "weather", title: "Weather", version: "v1", ready: true)
        let list = HermesWidgetList(widgets: [item])
        precondition(list.selected("deleted") == nil && list.selected(nil)?.id == "weather")
        let pair = HermesWidgetList.Pictures(id: item.id, version: "v1", dark: Data([1]), light: Data([2]))
        let url = item.pictureFile(in: directory, size: "small")
        try PropertyListEncoder().encode(pair).write(to: url, options: .atomic)
        let saved = item.cachedImages(in: directory, size: "small")
        precondition(saved?.dark == pair.dark && saved?.light == pair.light)
        precondition(item.cachedImages(in: directory, size: "large") == nil)
        var changed = item
        changed.version = "v2"
        precondition(changed.cachedImages(in: directory, size: "small") == nil)
        changed = item
        changed.ready = false
        precondition(changed.cachedImages(in: directory, size: "small") == nil)
        try Data([0]).write(to: url)
        precondition(item.cachedImages(in: directory, size: "small") == nil)
    }
}
