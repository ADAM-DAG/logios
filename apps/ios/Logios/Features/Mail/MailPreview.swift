import SwiftUI

/// What a long press on a mail lifts out, read like a page of the mail itself:
/// who and when, the subject, Hermes's note if the briefing has one, then the
/// latest message, fading out where the preview ends. Tap it to open the mail.
///
/// Hosted outside the app's environment, so the store comes in by hand. It
/// loads the conversation on appear and grows when the messages arrive.
struct MailPreview: View {
    var store: AppStore
    var id: String
    var item: DigestItem?

    private var mail: Mail? { store.mail(id) }

    private var from: String { item?.from ?? mail.map { $0.from.isEmpty ? $0.address : $0.from } ?? "" }
    private var subject: String {
        let s = mail?.subject ?? item?.title ?? ""
        return s.isEmpty ? "(no subject)" : s
    }

    /// The newest message that isn't a note.
    private var latest: MailMessage? { (mail?.messages ?? []).last { $0.kind != .note } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
                .padding(.bottom, 14)

            Text(subject)
                .font(.title3.weight(.semibold))
                .foregroundStyle(Palette.t1)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)

            if let item {
                note(item).padding(.top, 14)
            }

            message.padding(.top, 16)
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.card)
        .animation(Motion.smooth, value: mail?.loaded)
        .task(id: store.live) { await store.loadMail(id) }
    }

    private var header: some View {
        HStack(spacing: 12) {
            SenderAvatar(name: from, address: mail?.address, square: mail?.service == true, size: 38)
            VStack(alignment: .leading, spacing: 1) {
                Text(from).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.t1).lineLimit(1)
                if let detail { Text(detail).font(.footnote).foregroundStyle(Palette.t3).lineLimit(1) }
            }
            Spacer(minLength: 8)
            if let at = latest?.at ?? mail?.receivedAt {
                Text(Fmt.mailTime(at)).font(.footnote).monospacedDigit().foregroundStyle(Palette.t3)
            }
        }
    }

    private var detail: String? {
        var parts: [String] = []
        if let p = mail?.project { parts.append(p) }
        if let n = mail?.messages?.filter({ $0.kind != .note }).count ?? mail?.count, n > 1 { parts.append("\(n) messages") }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// Hermes's line, with the date in its tone when there is one.
    private func note(_ item: DigestItem) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            LogiosMark(size: 13, color: Palette.t2)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 2 }
            VStack(alignment: .leading, spacing: 4) {
                Text(item.why).font(.subheadline).foregroundStyle(Palette.t1).fixedSize(horizontal: false, vertical: true)
                if let due = item.due {
                    let d = Fmt.due(due)
                    Label(d.text, systemImage: "calendar")
                        .labelStyle(PeekLabel())
                        .font(.footnote.weight(.medium)).monospacedDigit()
                        .foregroundStyle(d.tone == .normal ? Palette.t2 : d.tone.color)
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.fill, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    /// The latest message as plain reading text. If he wrote last, it says so.
    @ViewBuilder
    private var message: some View {
        let text = latest.map { QuoteSplit($0.text).main } ?? mail?.summary ?? ""
        let clean = Self.clean(text)
        if !clean.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                if let latest, latest.kind == .outgoing {
                    Label("You replied", systemImage: "arrowshape.turn.up.left")
                        .labelStyle(PeekLabel())
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(Palette.t3)
                } else if let latest, !latest.sender.isEmpty, latest.sender != from {
                    Text(latest.sender).font(.footnote.weight(.medium)).foregroundStyle(Palette.t3)
                }
                let long = clean.count > 360 || clean.split(separator: "\n").count > 8
                Text(clean)
                    .font(.subheadline)
                    .lineSpacing(3)
                    .foregroundStyle(Palette.t2)
                    .lineLimit(9)
                    .fixedSize(horizontal: false, vertical: true)
                    .mask(
                        LinearGradient(stops: [.init(color: .black, location: long ? 0.65 : 1), .init(color: .black.opacity(long ? 0 : 1), location: 1)],
                                       startPoint: .top, endPoint: .bottom)
                    )
            }
        }
    }

    /// Mail text as it reads: no classification banner, no invisible padding,
    /// one line break where mail clients leave three.
    static func clean(_ text: String) -> String {
        text
            .replacingOccurrences(of: #"^\s*(General Business|Internal|Public|Confidential|Restricted)\s*\n"#, with: "", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "[\u{034F}\u{00AD}\u{200B}-\u{200F}\u{2060}\u{FEFF}\u{180E}]", with: "", options: .regularExpression)
            .replacingOccurrences(of: #"[ \t\u{00A0}\u{2007}]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"(\s*\n)+\s*"#, with: "\n", options: .regularExpression)
            // Hard-wrapped lines: a line that carries on in lowercase belongs to the one above.
            .replacingOccurrences(of: #"(?<=[\p{L},;])\n(?=\p{Ll})"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
