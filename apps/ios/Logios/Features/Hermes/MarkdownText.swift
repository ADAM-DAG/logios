import SwiftUI

/// Hermes replies are Markdown. Blocks (headings, lists, quotes, code, tables)
/// are laid out here; inline styling comes from AttributedString.
struct MarkdownText: View {
    var text: String

    enum Block: Hashable {
        case heading(Int, String)
        case paragraph(String)
        case bullet([String])
        case numbered([String])
        case quote(String)
        case code(String)
        case rule
    }

    var body: some View {
        let blocks = Self.parse(text)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                view(block)
            }
        }
        .textSelection(.enabled)
    }

    @ViewBuilder
    private func view(_ block: Block) -> some View {
        switch block {
        case .heading(let level, let s):
            Text(Self.inline(s))
                .font(level <= 2 ? .headline : .subheadline.weight(.semibold))
                .foregroundStyle(Palette.t1)
                .padding(.top, 4)
        case .paragraph(let s):
            Text(Self.inline(s)).font(.body).foregroundStyle(Palette.t1).lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
        case .bullet(let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text("•").foregroundStyle(Palette.t3)
                        Text(Self.inline(item)).foregroundStyle(Palette.t1).lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .font(.body)
        case .numbered(let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(i + 1).").monospacedDigit().foregroundStyle(Palette.t3)
                        Text(Self.inline(item)).foregroundStyle(Palette.t1).lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .font(.body)
        case .quote(let s):
            Text(Self.inline(s)).font(.body).foregroundStyle(Palette.t2)
                .padding(.leading, 12)
                .overlay(alignment: .leading) { Rectangle().fill(Palette.line2).frame(width: 2) }
        case .code(let s):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(s).font(.system(.footnote, design: .monospaced)).foregroundStyle(Palette.t2)
                    .padding(12)
            }
            .background(Palette.fill, in: ConcentricRectangle(corners: .concentric(minimum: 10), isUniform: true))
        case .rule:
            Rectangle().fill(Palette.line).frame(height: 1)
        }
    }

    static func inline(_ s: String) -> AttributedString {
        var a = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        for run in a.runs where run.link != nil {
            a[run.range].underlineStyle = .single
        }
        return a
    }

    static func parse(_ text: String) -> [Block] {
        var blocks: [Block] = []
        var para: [String] = []
        var list: [String] = []
        var ordered = false
        var code: [String]?

        func flushPara() {
            if !para.isEmpty { blocks.append(.paragraph(para.joined(separator: "\n"))); para = [] }
        }
        func flushList() {
            if !list.isEmpty { blocks.append(ordered ? .numbered(list) : .bullet(list)); list = [] }
        }

        for raw in text.components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if code != nil {
                if line.hasPrefix("```") { blocks.append(.code(code!.joined(separator: "\n"))); code = nil } else { code!.append(raw) }
                continue
            }
            if line.hasPrefix("```") { flushPara(); flushList(); code = []; continue }
            if line.isEmpty { flushPara(); flushList(); continue }
            if line == "---" || line == "***" { flushPara(); flushList(); blocks.append(.rule); continue }
            if let m = line.range(of: #"^#{1,6}\s+"#, options: .regularExpression) {
                flushPara(); flushList()
                let level = line[m].filter { $0 == "#" }.count
                blocks.append(.heading(level, String(line[m.upperBound...])))
                continue
            }
            if let m = line.range(of: #"^[-*•]\s+"#, options: .regularExpression) {
                flushPara()
                if ordered { flushList() }
                ordered = false
                list.append(String(line[m.upperBound...]))
                continue
            }
            if let m = line.range(of: #"^\d+[.)]\s+"#, options: .regularExpression) {
                flushPara()
                if !ordered { flushList() }
                ordered = true
                list.append(String(line[m.upperBound...]))
                continue
            }
            if line.hasPrefix(">") {
                flushPara(); flushList()
                blocks.append(.quote(line.dropFirst().trimmingCharacters(in: .whitespaces)))
                continue
            }
            if line.hasPrefix("|") {
                // Tables: keep them readable as aligned text, skip the separator row.
                flushPara(); flushList()
                if line.range(of: #"^\|[\s:|-]+\|$"#, options: .regularExpression) != nil { continue }
                let cells = line.trimmingCharacters(in: CharacterSet(charactersIn: "|")).components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
                blocks.append(.paragraph(cells.joined(separator: "  ·  ")))
                continue
            }
            if !list.isEmpty && raw.hasPrefix("  ") {
                list[list.count - 1] += " " + line
                continue
            }
            flushList()
            para.append(line)
        }
        if let code { blocks.append(.code(code.joined(separator: "\n"))) }
        flushPara()
        flushList()
        return blocks
    }
}
