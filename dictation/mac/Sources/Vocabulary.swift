import Foundation

struct Entry: Codable, Identifiable, Equatable {
  var id = UUID()
  var spelling = ""
  var aliases: [String] = []
  var snippet = ""

  var isSnippet: Bool { !snippet.isEmpty }
  var phrases: [String] { [spelling] + aliases }
}

/// All keys are literal. A replacement is never scanned again, so rules cannot form loops.
struct Vocabulary {
  static let file = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/Logios Dictation/vocabulary.json")

  let entries: [Entry]
  private let words: [String: String]
  private let snippets: [String: String]
  private let matcher: NSRegularExpression?

  enum Problem: LocalizedError {
    case empty
    case conflict(String)
    case invalid
    var errorDescription: String? {
      switch self {
      case .empty: "Enter a spelling or spoken shortcut."
      case .conflict(let key): "“\(key)” already belongs to another entry. Edit that entry instead."
      case .invalid: "Use a shorter, single-line phrase and a non-empty expansion."
      }
    }
  }

  static func key(_ value: String) -> String {
    value.precomposedStringWithCanonicalMapping.lowercased()
      .split(whereSeparator: { $0.isWhitespace || "-‐‑–".contains($0) }).joined(separator: " ")
  }
  init(_ entries: [Entry] = []) throws {
    var words = [String: String]()
    var snippets = [String: String]()
    var owners = [String: UUID]()
    for entry in entries {
      for phrase in entry.phrases {
        let k = Self.key(phrase)
        guard !k.isEmpty else { throw Problem.empty }
        guard phrase.count <= 160, !phrase.contains(where: \.isNewline),
          entry.snippet.count <= 10000
        else { throw Problem.invalid }
        if let owner = owners[k], owner != entry.id { throw Problem.conflict(phrase) }
        owners[k] = entry.id
        if entry.isSnippet { snippets[k] = entry.snippet } else { words[k] = entry.spelling }
      }
    }
    self.entries = entries
    self.words = words
    self.snippets = snippets
    let alternatives = words.keys.sorted { $0.count > $1.count }.map {
      $0.components(separatedBy: " ").map(NSRegularExpression.escapedPattern(for:)).joined(
        separator: #"[ \t‐‑–-]++"#)
    }
    // Skip links, addresses, paths and inline code before testing phrase boundaries.
    let skip = #"(?:`[^`\n]*`|(?:https?://|www\.|[\w.+-]+@|[\w.-]+/|/)[^\s]+)"#
    let pattern =
      skip + #"|(?<![\w@./-])("# + alternatives.joined(separator: "|") + #")(?![\w@/-]|\.\w)"#
    matcher =
      words.isEmpty ? nil : try NSRegularExpression(pattern: pattern, options: .caseInsensitive)
  }

  static func read(from url: URL = file) throws -> Vocabulary {
    guard FileManager.default.fileExists(atPath: url.path) else { return try Vocabulary() }
    return try Vocabulary(JSONDecoder().decode([Entry].self, from: Data(contentsOf: url)))
  }
  func save(to url: URL = file) throws {
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true,
      attributes: [.posixPermissions: 0o700])
    let data = try JSONEncoder().encode(entries)
    try data.write(to: url, options: .atomic)
  }
  func expansion(_ text: String) -> String? {
    let trigger = text.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(
      in: CharacterSet(charactersIn: ".!?。"))
    return snippets[Self.key(trigger)]
  }

  func prepare(_ raw: String, style: WritingStyle, language: String, context: EnglishContext?) async
    -> String
  {
    await review(raw, style: style, language: language, context: context).text
  }

  func review(_ raw: String, style: WritingStyle, language: String, context: EnglishContext?) async
    -> Punctuation.Outcome
  {
    guard let context, EnglishContext.supported(style: style, language: language),
      expansion(raw) == nil
    else { return .init(text: raw) }
    var edited = await context.review(raw)
    // An edit must never turn ordinary prose into a snippet trigger.
    if expansion(edited.text) != nil {
      edited.text = raw
      if edited.rewrite == .used { edited.rewrite = .changed }
    }
    return edited
  }

  func apply(_ text: String, style: WritingStyle) -> String {
    guard style != .verbatim else { return text }
    if let expansion = expansion(text) { return expansion }
    return applySpellings(style.apply(text))
  }

  func applySpellings(_ text: String) -> String {
    let formatted = text.precomposedStringWithCanonicalMapping
    guard let matcher else { return formatted }
    let source = formatted as NSString
    let result = NSMutableString(string: formatted)
    let matches = matcher.matches(in: formatted, range: NSRange(location: 0, length: source.length))
    for match in matches.reversed() where match.range(at: 1).location != NSNotFound {
      let range = match.range(at: 1)
      if let word = words[Self.key(source.substring(with: range))] {
        result.replaceCharacters(in: range, with: word)
      }
    }
    return result as String
  }
}
