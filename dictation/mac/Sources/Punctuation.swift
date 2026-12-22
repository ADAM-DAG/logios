import Foundation

/// Transfer punctuation onto the recognizer's words. Never paste a generated
/// sentence directly, even when it looks similar or is more fluent.
enum Punctuation {
  private struct Word {
    let text: String
    let mark: String
    var key: String { text.lowercased().replacingOccurrences(of: "’", with: "'") }

    init(_ token: Substring) {
      let suffix = token.reversed().prefix { ".,!?;".contains($0) }
      text = String(token.dropLast(suffix.count))
      mark = String(suffix.reversed())
    }
  }

  // A spelling change requires BOTH the model and a matching local phrase.
  // Never apply a global replacement for a homophone.
  private static func allowed(_ words: [Word], at i: Int, to new: String) -> Bool {
    let old = words[i]
    guard old.text.dropFirst().allSatisfy({ !$0.isUppercase }), old.mark.isEmpty else {
      return false
    }
    let next = words.dropFirst(i + 1).prefix(2).map(\.key)
    let previous = i > 0 ? words[i - 1].key : ""
    switch (old.key, new) {
    case ("right", "write"):
      return ["a message", "an email", "a letter", "a reply", "a note", "the email", "the message"]
        .contains(next.joined(separator: " "))
        && ["please", "you", "to", "can", "could", "will", "also", ""].contains(previous)
    case ("male", "mail"):
      return
        (["my", "your", "the"].contains(previous) && i > 1
        && ["got", "received", "check", "read", "sent"].contains(words[i - 2].key)
        && (next.isEmpty || ["today", "yesterday", "yet"].contains(next.first ?? "")))
    case ("whether", "weather"):
      return previous == "the"
        && ["is", "in", "today", "tomorrow", "forecast", "like"].contains(next.first ?? "")
    case ("their", "there"):
      return
        (["is", "are", "was", "were", "isn't", "aren't"].contains(previous)
        && ["a", "an", "any"].contains(next.first ?? ""))
        || (["if", "when"].contains(previous)
          && ["is", "are", "was", "were"].contains(next.first ?? ""))
    case ("its", "it's"):
      return ["if", "whether", "think", "because"].contains(previous)
        && ["faster", "slower", "better", "working", "possible", "going"].contains(next.first ?? "")
    default: return false
    }
  }

  // Preserve the one-to-one word mapping used by live previews by removing
  // clear speech disfluencies before both preview and final punctuation.
  static func prepared(_ source: String) -> String {
    guard eligible(source) else { return source }
    var text = source
    func replace(_ pattern: String, _ replacement: String) {
      text = text.replacingOccurrences(of: pattern, with: replacement, options: .regularExpression)
    }
    // A standalone hesitation before more speech, never part of a name.
    replace(#"(^| )[Uu](?:m+|h+),? +(?=\p{L})"#, "$1")
    // Only treat "you know" as a pause after a phrase. Keep questions,
    // "let you know", "what you know", and other literal uses.
    let literal =
      "do|did|don['’]t|didn['’]t|would|could|can|will|let|that|if|when|what|how|why|who|where|whether|think|hope|sure|know|as|once|unless|until|people|someone|anyone|everybody|everything|thing|things|all"
    let before = #"(?i)(?<![\p{L}’'\d])(?!(?:"# + literal + #")\b)([\p{L}’']+)"#
    replace(before + #", you know([.!?])(?= |$)"#, "$1$2")
    let pause = before + #",? you know,? "#
    replace(pause + #"(right now|at the moment|in fact|the problem is)\b"#, "$1. $2")
    replace(pause + #"(?=(?:just like|so|but|and|that would|that's|it's)\b)"#, "$1, ")
    replace(pause + #"(?=(?:until|before|after|because)\b)"#, "$1 ")
    // Remove a hesitation between a conjunction and a quantity, keeping
    // comparison phrases such as "looks like a small box".
    replace(#"(?i)\b(and|or) like,? (a (?:little|tiny) bit\b)"#, "$1 $2")
    replace(#"(?i)\b(and|or) like,? (?=(?:try|make|check|send|change|move|wait)\b)"#, "$1 ")
    // A rephrased location must have the same direction and object.
    for pair in ["under|below|beneath", "over|above", "beside|next to"] {
      let direction = "(?:" + pair + ")"
      replace(
        #"(?i)\b"# + direction + #" (the [\p{L}-]+),? (?:then )?or (?:like|rather) ("# + direction
          + #" \1)(?=$|[.,?!]| (?:that|which|and|so|to|but)\b)"#, "$2")
    }
    return text
  }

  static func eligible(_ source: String) -> Bool {
    guard !source.contains(where: { "\n`\"“@\\".contains($0) }),
      source.range(
        of: #"(?i)\b(new line|new paragraph|bullet point)\b"#,
        options: .regularExpression) == nil
    else { return false }
    // A branch or a phrase like "and/or" isn't a URL. Admit only simple
    // slash-separated tokens. Exclude URL schemes, domain paths and absolute paths.
    return source.split(whereSeparator: \.isWhitespace).allSatisfy {
      !$0.contains("/")
        || $0.range(
          of: #"^[\w-]+(?:/[\w-]+)+[.,!?]?$"#, options: .regularExpression) != nil
    }
  }

  // A single changed word should not erase punctuation everywhere else.
  // Align exact words only. Copy marks inside unchanged spans, never draft
  // words or punctuation across a gap, then run the ordinary validator.
  static func recovered(_ proposal: String, for source: String) -> String? {
    let raw = source.split(whereSeparator: \.isWhitespace).map(Word.init)
    let draft = proposal.split(whereSeparator: \.isWhitespace).map(Word.init)
    guard raw.count >= 6, draft.count <= raw.count + 8 else { return nil }
    let changes = draft.map(\.key).difference(from: raw.map(\.key))
    guard changes.count <= max(2, raw.count / 4) else { return nil }
    var removed = Set<Int>()
    var inserted = Set<Int>()
    for change in changes {
      switch change {
      case .remove(let i, _, _): removed.insert(i)
      case .insert(let i, _, _): inserted.insert(i)
      }
    }
    var words = raw.map { $0.text + $0.mark }
    var j = 0
    for i in raw.indices where !removed.contains(i) {
      while inserted.contains(j) { j += 1 }
      guard j < draft.count, raw[i].key == draft[j].key else { return nil }
      if !removed.contains(i - 1), !inserted.contains(j - 1),
        !removed.contains(i + 1), !inserted.contains(j + 1), !draft[j].mark.isEmpty
      {
        words[i] = raw[i].text + draft[j].mark
      }
      j += 1
    }
    return validated(words.joined(separator: " "), for: source)
  }

  static func validated(_ proposal: String, for source: String) -> String? {
    let original = source.split(whereSeparator: \.isWhitespace).map(Word.init)
    let draft = proposal.split(whereSeparator: \.isWhitespace).map(Word.init)
    guard !draft.isEmpty, draft.count <= original.count else { return nil }
    var index = 0
    var result = [String]()
    var start = true
    var movedBoundary = false
    for (i, old) in original.enumerated() {
      guard !old.text.isEmpty, index < draft.count else { return nil }
      let suggested = draft[index]
      var word = old.text
      var mark = old.mark
      let continues = movedBoundary
      movedBoundary = false
      if old.key == suggested.key || allowed(original, at: i, to: suggested.key) {
        if old.key != suggested.key { word = suggested.key }
        // Keep existing boundaries, numbers, abbreviations and internal punctuation.
        if (mark.isEmpty || mark == ",") && [".", "?", ",", "!"].contains(suggested.mark) {
          mark = suggested.mark
        } else if (mark.isEmpty || mark == ",") && suggested.mark == ";" {
          mark = "."
        } else if mark == "." && suggested.mark == "?" {
          mark = "?"
        } else if start, old.key == "also", mark == ".", suggested.mark == "," {
          // A shifted boundary can otherwise leave "Also." on its own.
          mark = ","
          movedBoundary = true
        }
        index += 1
      } else {
        // If a conjunction or hesitation was skipped, put it back. Anything
        // more substantial means the proposed alignment is unsafe.
        let hesitation =
          (old.key == "you" && i + 1 < original.count && original[i + 1].key == "know")
          || (old.key == "know" && i > 0 && original[i - 1].key == "you")
        guard original.count - i > draft.count - index,
          hesitation || ["and", "but", "or", "so", "um", "uh"].contains(old.key)
        else { return nil }
      }
      if start && !word.contains("/") && word.first?.isLowercase == true
        && !word.dropFirst().contains(where: \.isUppercase)
      {
        word = word.prefix(1).uppercased() + word.dropFirst()
      } else if !start,
        old.key == "to"
          || (result.last?.hasSuffix(",") == true
            && ["better", "faster", "slower", "smoother", "cleaner"].contains(old.key)),
        suggested.text == old.key, old.text == old.key.capitalized
      {
        word = old.key
      } else if continues
        && [
          "why", "when", "what", "how", "where", "can", "could", "would", "do", "does", "is", "are",
        ].contains(old.key)
      {
        word = word.lowercased()
      } else if ["i", "i'm", "i've", "i'll", "i'd"].contains(old.key) {
        word = "I" + word.dropFirst()
      }
      result.append(word + mark)
      start = [".", "?", "!"].contains(mark)
    }
    guard index == draft.count else { return nil }
    return result.joined(separator: " ")
  }

  static func listCues(in source: String) -> Bool {
    source.range(
      of: #"(?i)\bnumber (?:one|two|1|2)\b.*?\bnumber (?:two|three|2|3)\b"#,
      options: .regularExpression) != nil
  }

  // Shorter passages reduce the chance of a skipped phrase invalidating
  // a whole dictation. Prefer a sentence boundary, then a new question.
  static func boundary(_ words: [Substring], from offset: Int) -> Int {
    let end = offset + 105
    guard end < words.count else { return words.count }
    // Keep short lists together. Splitting between a marker and its body
    // deprives the model of the context needed to punctuate either half.
    if words.count - offset <= 160,
      listCues(in: words[offset...].joined(separator: " "))
    {
      return words.count
    }
    let candidates = (offset + 55)...end
    if let split = candidates.last(where: { ".?!".contains(words[$0 - 1].last ?? " ") }) {
      return split
    }
    let starters = [
      "can you", "can we", "could you", "would you", "do you", "is there",
      "what if", "what do", "how do", "why do", "how can", "should we",
    ]
    return candidates.last {
      $0 + 1 < words.count
        && starters.contains(words[$0...($0 + 1)].joined(separator: " ").lowercased())
    } ?? end
  }

  /// Only reuse validated punctuation through the last complete sentence
  /// that still matches the final recognizer output. Never splice ASR results.
  struct Preview: Sendable {
    let source: String
    let edited: String

    func prefix(matching final: [Substring]) -> (words: Int, text: String)? {
      let raw = source.split(separator: " ")
      let ready = edited.split(separator: " ")
      guard raw.count == ready.count else { return nil }
      var count = 0
      for i in 0..<min(raw.count, final.count) {
        guard raw[i] == final[i] else { break }
        if ".?!".contains(raw[i].last ?? " "), ".?!".contains(ready[i].last ?? " ") {
          count = i + 1
        }
      }
      guard count > 0 else { return nil }
      let original = final.prefix(count).joined(separator: " ")
      let candidate = ready.prefix(count).joined(separator: " ")
      guard let text = validated(candidate, for: original) else { return nil }
      return (count, text)
    }
  }

  enum Status: String {
    case skipped = "Qwen punctuation skipped"
    case reviewed = "Qwen punctuation checked"
    case partial = "Qwen punctuation partly applied"
    case rejected = "Qwen punctuation rejected"
    case unavailable = "Qwen punctuation unavailable"
  }

  struct Outcome {
    var text: String
    var status: Status = .skipped
    var rewrite: Rewrite.Decision?
    var proposal: String?
    var summary: String {
      guard let rewrite else { return status.rawValue }
      return rewrite == .used ? rewrite.rawValue : rewrite.rawValue + " · " + status.rawValue
    }
  }

  static func process(
    _ source: String, preview: Preview? = nil,
    suggest: @Sendable (String) async -> String?
  ) async -> Outcome {
    // A validated draft has one output word per input word. Restore any
    // original paragraph breaks after reviewing the prose as one message.
    let lines = source.components(separatedBy: "\n")
    let flat = lines.joined(separator: " ")
    guard eligible(flat) else { return Outcome(text: source) }
    var accepted = false
    var failure: Status?
    let words = flat.split(separator: " ")
    var result = [String]()
    var offset = 0
    if let match = preview?.prefix(matching: words) {
      result.append(match.text)
      offset = match.words
      accepted = true
    }
    while offset < words.count {
      guard !Task.isCancelled else { return Outcome(text: source) }
      let end = boundary(words, from: offset)
      let chunk = words[offset..<end].joined(separator: " ")
      guard let proposal = await suggest(chunk) else {
        failure = .unavailable
        result.append(words[offset...].joined(separator: " "))
        break
      }
      // Never use a rewrite. Recover punctuation on unchanged spans instead.
      let safe = validated(proposal, for: chunk) ?? recovered(proposal, for: chunk)
      if safe == nil { failure = .rejected } else { accepted = true }
      var text = safe ?? chunk
      if offset > 0, !".?!".contains(result.last?.last ?? " "),
        let first = chunk.first, first.isLowercase, text.first?.isUppercase == true
      {
        text = String(first) + text.dropFirst()
      }
      if end < words.count && chunk.last?.isLetter == true && ".?!,".contains(text.last ?? " ")
        && (end - offset == 105 || text.last == ",")
      {
        text.removeLast()
      }
      result.append(text)
      offset = end
    }
    let status: Status = accepted ? (failure == nil ? .reviewed : .partial) : (failure ?? .skipped)
    guard accepted else { return Outcome(text: source, status: status) }
    var text = result.joined(separator: " ")
    if lines.count > 1 {
      let tokens = text.split(separator: " ")
      guard tokens.count == words.count else { return Outcome(text: source, status: .rejected) }
      var start = 0
      text = lines.map { line in
        let end = start + line.split(separator: " ").count
        defer { start = end }
        return tokens[start..<end].joined(separator: " ")
      }.joined(separator: "\n")
    }
    return Outcome(text: text, status: status)
  }
}
