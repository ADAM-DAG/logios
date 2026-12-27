import SwiftUI

// Parse a completed response once. Streaming deltas remain lightweight and no
// message can request external resources or execute provider-supplied content.
enum AnswerBlock: Sendable {
  case prose(AttributedString)
  case heading(String)
  case code(String, String)
  case table([[String]])

  static func blocks(_ text: String) async -> [Self] {
    guard text.utf8.count < 250000 else { return [.prose(AttributedString(text))] }
    let lines = text.components(separatedBy: "\n")
    var output = [Self]()
    var paragraph = [String]()
    var i = 0
    func finishParagraph() {
      let body = paragraph.joined(separator: "\n").boardTrim
      paragraph.removeAll()
      guard !body.isEmpty else { return }
      let value = try? AttributedString(
        markdown: body, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))
      output.append(.prose(value ?? AttributedString(body)))
    }
    func cells(_ line: String) -> [String] {
      line.trimmingCharacters(in: CharacterSet(charactersIn: "| ")).components(separatedBy: "|")
        .map(\.boardTrim)
    }
    while i < lines.count, !Task.isCancelled {
      if output.count >= 200 {
        paragraph.append(lines[i...].joined(separator: "\n"))
        break
      }
      let raw = lines[i]
      let line = raw.boardTrim
      i += 1
      if line.hasPrefix("```") {
        finishParagraph()
        let language = String(line.dropFirst(3)).boardTrim
        let first = i
        while i < lines.count, !lines[i].boardTrim.hasPrefix("```") { i += 1 }
        let source = lines[first..<i].joined(separator: "\n")
        i += 1
        if language == "html-render", let formatted = await MessageText.formatted(source) {
          output.append(.prose(formatted))
        } else {
          output.append(.code(language, source))
        }
      } else if line.hasPrefix("#"), let end = line.firstIndex(of: " "),
        line[..<end].allSatisfy({ $0 == "#" })
      {
        finishParagraph()
        output.append(.heading(String(line[end...]).boardTrim))
      } else if i < lines.count, line.contains("|"), lines[i].contains("---"),
        lines[i].allSatisfy({ "| :-".contains($0) })
      {
        finishParagraph()
        var grid = [cells(line)]
        i += 1
        while i < lines.count, lines[i].contains("|"), grid.count < 80 {
          grid.append(cells(lines[i]))
          i += 1
        }
        output.append(.table(grid))
      } else {
        paragraph.append(
          line.hasPrefix("- ") || line.hasPrefix("* ") ? "• " + line.dropFirst(2) : raw)
      }
    }
    finishParagraph()
    return output
  }
}

struct AnswerView: View {
  let text: String
  let streaming: Bool
  @State private var blocks = [AnswerBlock]()
  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      if streaming || blocks.isEmpty {
        Text(verbatim: text)
      } else {
        ForEach(blocks.indices, id: \.self) { i in
          switch blocks[i] {
          case .prose(let value): Text(value)
          case .heading(let value): Text(value).font(.headline)
          case .code(let language, let body):
            VStack(alignment: .leading, spacing: 8) {
              HStack {
                Text(language.or("Code")).font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("Copy code", systemImage: "doc.on.doc") { copyText(body) }.buttonStyle(
                  .borderless)
              }
              ScrollView(.horizontal) { Text(verbatim: body).font(.callout.monospaced()) }
            }.padding(12).background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
          case .table(let grid):
            ScrollView(.horizontal) {
              Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 6) {
                ForEach(grid.indices, id: \.self) { r in
                  GridRow {
                    ForEach(grid[r].indices, id: \.self) { c in
                      Text(grid[r][c]).fontWeight(r == 0 ? .semibold : .regular)
                    }
                  }
                  Divider()
                }
              }
            }
          }
        }
      }
    }.textSelection(.enabled).lineSpacing(4).task(id: streaming ? "" : text) {
      if !streaming {
        let parsed = await AnswerBlock.blocks(text)
        if !Task.isCancelled { blocks = parsed }
      }
    }
    .contextMenu { Button("Copy reply") { copyText(text) } }
  }
}
