import Foundation

/// A rewrite is allowed to change words. These are conservative rejection
/// checks, not a proof of semantic equivalence. Keep the original in Recent.
enum Rewrite {
  enum Decision: String {
    case used = "Qwen rewrite applied"
    case changed = "Rewrite rejected"
    case unavailable = "Rewrite unavailable"
    case tooLong = "Too long for a single rewrite"
  }

  static func fits(_ text: String) -> Bool {
    text.utf8.count <= 3500 && text.split(whereSeparator: \.isWhitespace).count <= 550
  }

  private static func matches(_ pattern: String, _ text: String) -> [String] {
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
    let raw = text as NSString
    return regex.matches(in: text, range: NSRange(location: 0, length: raw.length)).map {
      raw.substring(with: $0.range)
    }
  }

  // Keep an already punctuated introduction. Otherwise a well-formatted
  // list can hide a new commitment in the opening paragraph.
  static func preserveIntroduction(_ draft: String, for source: String) -> String {
    guard let first = source.range(of: "\n1. "), let other = draft.range(of: "\n1. "),
      source.contains("\n2. "), draft.contains("\n2. ")
    else { return draft }
    let intro = source[..<first.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
    guard let last = intro.last, ".!?".contains(last) else { return draft }
    return intro + "\n" + draft[other.lowerBound...]
  }

  static func acceptable(_ draft: String, for source: String) -> Bool {
    let a = source.replacingOccurrences(of: "’", with: "'")
    let b = draft.replacingOccurrences(of: "’", with: "'")
    guard !b.isEmpty, b.count <= a.count * 3 / 2 + 20,
      b.range(
        of: #"(?i)^(?:yes,? I|here(?:'s| is)|sure[,!]|transcript:|as an AI|of course[,!])"#,
        options: .regularExpression) == nil,
      !b.contains("**"), !b.contains("`"), !b.contains("://"), !b.contains("@")
    else { return false }

    // Protect amounts, times, paths, named identifiers and ordered list labels.
    let literals =
      #"[$€£]?\d+(?:[.,:/-]\d+)*%?|[\w-]+(?:/[\w-]+)+|\b(?:[A-Z]{2,}|\w+[a-z][A-Z]\w*)\b"#
    guard matches(literals, a) == matches(literals, b),
      matches(#"(?m)^\d+\. "#, a) == matches(#"(?m)^\d+\. "#, b)
    else { return false }
    let original = a.lowercased()
    let edited = b.lowercased()
    func commitments(_ text: String) -> [String] {
      let expanded = text.replacingOccurrences(of: "n't", with: " not").replacingOccurrences(
        of: "cannot", with: "can not")
      return matches(
        #"\b(?:not|no|never|unless|without|only|except|until|before|after|at least|at most|more than|less than|must|mustn't|may not|if|today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|one|two|three|four|five|six|seven|eight|nine|ten)\b"#,
        expanded)
    }
    guard commitments(original) == commitments(edited),
      edited.filter({ $0 == "?" }).count >= original.filter({ $0 == "?" }).count,
      !edited.contains("why not") || original.contains("why not")
    else { return false }
    let questions = #"\b(?:can|could|should|will|would|may) (?:i|we|you)\b"#
    guard matches(questions, original) == matches(questions, edited) else { return false }
    for phrase in [
      "i want you to", "i need you to", "i will", "i'll", "you must", "you should", "i authorize",
      "i agree", "please proceed",
    ] {
      if edited.contains(phrase) && !original.contains(phrase)
        && !(phrase == "i will" && original.contains("i'm going to"))
      {
        return false
      }
    }
    // A switched subject can transfer permission or responsibility.
    for pair in [("i", "you"), ("we", "you"), ("my", "your"), ("our", "your")] {
      for (from, to) in [pair, (pair.1, pair.0)] {
        for phrase in matches(#"\b\#(from) [a-z]{3,}\b"#, original) {
          let reversed = to + phrase.dropFirst(from.count)
          if !edited.contains(phrase), edited.contains(reversed), !original.contains(reversed) {
            return false
          }
        }
      }
    }
    let names = #"\b\p{Lu}\p{L}+\b"#
    let editedWords = Set(matches(#"\p{L}+"#, edited))
    for name in matches(names, a) where !editedWords.contains(name.lowercased()) {
      // Exclude common sentence openers and ASR capitalization artifacts.
      if ![
        "It", "If", "Is", "In", "Do", "So", "On", "We", "To", "As", "Of", "An", "At", "The", "And",
        "But", "You", "Can", "Could", "What", "When", "Why", "How", "That", "This", "Just",
        "Please", "Okay", "Also", "Look", "Right", "Better", "Master", "For", "Now", "Sub", "Let",
        "Then", "Yeah", "Well", "Actually",
      ].contains(name) {
        return false
      }
    }
    let words = #"[\p{L}\p{N}']+"#
    let raw = matches(words, original)
    let changed = matches(words, edited)
    guard !raw.isEmpty, changed.count * 2 >= raw.count, changed.count <= raw.count * 3 / 2 + 2
    else { return false }
    let vocabulary = Set(raw)
    let shared = changed.filter { vocabulary.contains($0) }.count
    guard shared * 100 >= changed.count * 60, shared * 100 >= raw.count * 42 else { return false }
    if raw.count <= 6 && changed != raw { return false }
    // Avoid swapping named recipients or moving a negation to a different action.
    let contacts = #"\b(?:to|for|with|from) [A-Z][a-z]+\b"#
    guard matches(contacts, a) == matches(contacts, b) else { return false }
    let forbidden = #"\b(?:do not|don't|never) [a-z]+\b"#
    func prohibitions(_ text: String) -> [String] {
      matches(forbidden, text.replacingOccurrences(of: "don't", with: "do not"))
    }
    guard prohibitions(original) == prohibitions(edited) else { return false }
    return true
  }
}
