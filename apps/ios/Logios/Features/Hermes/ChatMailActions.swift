import SwiftUI

struct ChatMailActions: View {
    @Environment(AppStore.self) private var store
    var message: ChatMessage
    var mail: ChatMail
    @State private var cancelling = false

    private var latest: Bool { store.chat.last?.id == message.id && !store.hermesStreaming }

    var body: some View {
        if let coverage = mail.coverage {
            Text(coverage).font(.footnote).foregroundStyle(Palette.t2)
        }
        if let gaps = mail.gaps, !gaps.isEmpty {
            Text(gaps.joined(separator: "\n")).font(.footnote).foregroundStyle(Palette.warn)
        }
        if let results = mail.results, !results.isEmpty {
            if mail.statusAction != nil {
                rows(results)
            } else {
                DisclosureGroup(results.count == 1 ? "1 message" : "\(results.count) messages") {
                    rows(results)
                }.font(.subheadline)
            }
        }
        if latest, let action = mail.approvalTitle {
            HStack {
                LButton(kind: .solid, disabled: cancelling, action: { store.approve(message) }) { Text(action) }
                if mail.statusAction != nil {
                    LButton(kind: .ghost, disabled: cancelling, action: {
                        cancelling = true
                        Task {
                            await store.cancelReview(message)
                            cancelling = false
                        }
                    }) { Text("Cancel") }
                }
            }
        } else if mail.statusAction != nil && mail.confirm == false {
            Text("Review cancelled.").font(.footnote).foregroundStyle(Palette.t2)
        } else if latest && mail.confirm != true {
            if mail.undoDone == true { followUp("Undo", "Undo marking done") }
            if mail.canMarkDone == true { followUp("Mark this page done", "Mark these done") }
            if mail.readMore == true { followUp("Read next section", "Continue reading message #1") }
            if mail.more == true { followUp("Continue search", "Continue search for older results") }
        }
    }

    private func followUp(_ label: String, _ prompt: String) -> some View {
        LButton(action: { store.sendChat(prompt) }) { Text(label) }
    }

    private func rows(_ results: [ChatMail.Result]) -> some View {
        ForEach(Array(results.enumerated()), id: \.offset) { index, result in
            Hairline()
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("\(index + 1). \(result.subject)").font(.subheadline)
                    Text([result.from, result.folder, result.mailbox].compactMap { $0 }.joined(separator: " · "))
                        .font(.footnote).foregroundStyle(Palette.t2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if latest && mail.statusAction == nil && mail.confirm != true {
                    Menu("Message actions", systemImage: "ellipsis.circle") {
                        Button("Read message") { store.sendChat("Read message #\(index + 1)") }
                        Button("Read thread") { store.sendChat("Show thread #\(index + 1)") }
                        if result.sent == false {
                            Button("Draft reply") { store.sendChat("Draft a reply to message #\(index + 1)") }
                        }
                        if result.canMarkDone == true {
                            Button("Mark done") { store.sendChat("Mark message #\(index + 1) done") }
                        }
                    }.labelStyle(.iconOnly)
                }
            }
        }
    }
}
