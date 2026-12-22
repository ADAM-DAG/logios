import Foundation

enum WritingStyle: String, CaseIterable {
  case formatted = "Formatted"
  case casual = "Casual"
  case clean = "Clean"
  case verbatim = "Verbatim"

  func serverCleanup(language: String) -> Bool {
    switch self {
    case .verbatim: return false
    case .clean: return true
    case .formatted, .casual: return language != "en"
    }
  }

  func apply(_ text: String) -> String {
    if self == .casual {
      let value = WritingStyle.formatted.apply(text)
      let message = value.dropLast()
      // Keep punctuation for multi-sentence messages, links and abbreviations.
      if value.hasSuffix("."), message.count < 150,
        !message.contains(where: { ".?!\n/@".contains($0) }),
        let last = message.split(separator: " ").last, last.count > 1,
        !["etc", "mr", "mrs", "dr", "prof", "vs", "inc", "jr", "sr"].contains(last.lowercased())
      {
        return String(message)
      }
      return value
    }
    guard self == .formatted else { return text }
    let changes: [(String, String)] = [
      (#"[ \t]+([,!?;:])(?=\s|$)"#, "$1"),
      (#"(?i)\b(to|on|at|for|from|by|in|with),[ \t]+(?:um+|uh+),[ \t]+"#, "$1 "),
      // Keep meaningful qualifiers such as "I mean", "like" and "actually".
      (#"^(?:Um+|Uh+|um+|uh+),[ \t]+(?=\p{Lu})"#, ""),
      (#",[ \t]+(?:um+|uh+),[ \t]+"#, ", "),
      // Only collapse short restarts with a pause and a repeated subject.
      (
        #"(?iu)\b((?:i|we|you|ik|wij|je|jij|εγώ|εμείς|θα|να|θέλω)(?:[ \t]+[\p{L}’']+){1,2}),[ \t]+\1\b"#,
        "$1"
      ),
      (#"(?iu)\b(i|ik|wij|εγώ),[ \t]+\1\b"#, "$1"),
      (#"(?i)(?<![\w/_.@-])logi(?:o|u)s(?![\w/@-]|\.\w)"#, "Logios"),
      (#"(?i)(?<![\w/_.@-])git ?hub(?![\w/@-]|\.\w)"#, "GitHub"),
    ]
    var output = text
    for (pattern, replacement) in changes {
      output = output.replacingOccurrences(
        of: pattern, with: replacement, options: .regularExpression)
    }
    // Require a pause or the beginning of a sentence before a spoken control.
    // Avoid interpreting prose such as “print a new line” as a command.
    let pattern =
      #"(?iu)(^|[,.:;!?][ \t]+)(new paragraph|nieuwe alinea|νέα παράγραφος|new line|nieuwe regel|νέα γραμμή|bullet point|opsommingsteken|κουκκίδα)\b[.,:;!?]?[ \t]+"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return output }
    let matches = regex.matches(in: output, range: NSRange(output.startIndex..., in: output))
    let source = output as NSString
    var formatted = ""
    var cursor = 0
    for match in matches {
      let prefix = source.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespaces)
      let command = source.substring(with: match.range(at: 2)).lowercased()
      let bullet = ["bullet point", "opsommingsteken", "κουκκίδα"].contains(command)
      let paragraph = ["new paragraph", "nieuwe alinea", "νέα παράγραφος"].contains(command)
      let end = NSMaxRange(match.range)
      guard end < source.length else { continue }
      let next = source.rangeOfComposedCharacterSequence(at: end)
      let letter = source.substring(with: next)
      guard !letter.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
      formatted += source.substring(
        with: NSRange(location: cursor, length: match.range.location - cursor))
      if !formatted.isEmpty {
        if bullet && !formatted.hasSuffix("\n") {
          if prefix == "," && formatted.split(separator: "\n").last?.hasPrefix("• ") != true {
            formatted += ":"
          } else if prefix != "," {
            formatted += prefix
          }
        } else if prefix != ","
          || formatted.range(
            of: #"(?i)^(hey|hi|dear|hello|hoi|hallo|beste|dag)\s+[^,\n]{1,40}$"#,
            options: .regularExpression) != nil
        {
          formatted += prefix
        } else {
          formatted += "."
        }
        formatted += paragraph ? "\n\n" : "\n"
      }
      if bullet { formatted += "• " }
      let word = source.substring(from: end).prefix {
        $0.isLetter || $0.isNumber || "._/@-".contains($0)
      }
      let preserve =
        word.dropFirst().contains(where: { $0.isUppercase })
        || word.dropLast().contains(where: { "._/@-".contains($0) })
      formatted += preserve ? letter : letter.uppercased()
      cursor = NSMaxRange(next)
    }
    formatted += source.substring(from: cursor)
    return formatted.isEmpty ? text : formatted
  }

  /// Add a separator between successive dictations when the editor exposes
  /// the character before the caret. Never read or rewrite the whole field.
  static func atCaret(_ text: String, after previous: Character?) -> String {
    guard let previous, let first = text.first, !previous.isWhitespace,
      previous.isLetter || previous.isNumber || ".,!?:;)]}”".contains(previous),
      first.isLetter || first.isNumber || "“‘".contains(first)
    else { return text }
    return " " + text
  }
}
