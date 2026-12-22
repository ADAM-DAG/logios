import Foundation

#if canImport(FoundationModels)
  import FoundationModels
#endif

enum EditingEngine: Sendable {
  case rules, apple
  case server(ServerEditor)

  static func select(server: ServerEditor?, localTranscript: Bool) -> Self {
    if let server { return localTranscript ? .rules : .server(server) }
    return Corrections.modelAvailable ? .apple : .rules
  }

  var isServer: Bool {
    if case .server = self { return true }
    return false
  }

  var location: String? {
    switch self {
    case .rules: return nil
    case .apple: return "Mac"
    case .server: return "Server"
    }
  }
}

/// The model can suggest a cut, never supply the resulting text. The actual
/// output is spliced from the original, including capitalization and punctuation.
enum Corrections {
  private static let cue =
    #"(?:[,;]|\s[-–—]|[.!?](?= (?:(?:no, )?make that|sorry,? I mean) ))\s*(?:(?:no|sorry)[, ]+)?(?:make that|I mean|sorry|no|actually)[, ]+"#
  private static let protected =
    #"(?i)\b(?:not|no|never|unless|without|only|except|if|until|avoid|skip|stop|but|instead|before|after|every|all|neither|nor|nothing|cannot|must|should|could|would|might|maybe|probably|possibly|please|definitely|just|less|more|under|over|at least|at most)\b|n['’]t\b"#
  private static let day =
    #"(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|yesterday)"#
  private static let time =
    #"(?:\d{1,2}(?::\d\d)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)"#

  static func fixed(_ source: String) -> String {
    guard !source.contains("`"), !source.contains("\""), !source.contains("“") else {
      return source
    }
    var text = source
    let month =
      #"(?:January|February|March|April|May|June|July|August|September|October|November|December)"#
    let color = #"(?:red|blue|orange|yellow|purple|green|gray|grey|white|black|brown|pink)"#
    for value in [day, time, month, color] {
      // Both sides must be the same kind of value. Don't drop units, a.m./p.m., or a range.
      let pattern =
        #"(?i)(?<![\w/.:@-])"# + value + cue + "(" + value
        + #")(?![\w/:@-]|\.\d| (?:is|was|could|seems|sounds|will|would|works|might|should)\b)"#
      text = text.replacingOccurrences(of: pattern, with: "$1", options: .regularExpression)
    }
    // Keep repeated prepositions when only the quantity or time changes.
    text = text.replacingOccurrences(
      of: #"(?i)\b(for|at) "# + time + cue + #"\1 ("# + time + #")(?![\w/:@-]|\.\d)"#,
      with: "$1 $2", options: .regularExpression)
    // Explicit replacement of a single noun, including a change of article.
    let replacement = #"(?i)\b(?:an? [a-z]+), no,? make that (an? [a-z]+)\b"#
    if let regex = try? NSRegularExpression(pattern: replacement),
      let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
      let range = Range(match.range, in: text), let keep = Range(match.range(at: 1), in: text),
      let marker = text[range].firstIndex(of: ","),
      text[range.lowerBound..<marker].range(of: protected, options: .regularExpression) == nil,
      text[keep].range(of: protected, options: .regularExpression) == nil
    {
      text.replaceSubrange(range, with: String(text[keep]))
    }
    // ASR may put a sentence boundary before an explicit repair. When both
    // alternatives share an ordering word, keep the replacement in that slot.
    let ordered =
      #"(?i)\b((?:the|a|an) (?:[a-z-]+ ){1,4}(first|next|last|today|tomorrow))[,.;] (?:sorry,? I mean|no,? make that|I mean),? ((?:the|a|an) (?:[a-z-]+ ){1,4}\2)\b"#
    if let regex = try? NSRegularExpression(pattern: ordered),
      let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
      let old = Range(match.range(at: 1), in: text), let new = Range(match.range(at: 3), in: text),
      let range = Range(match.range, in: text),
      text[old].range(of: protected, options: .regularExpression) == nil,
      text[new].range(of: protected, options: .regularExpression) == nil
    {
      text.replaceSubrange(range, with: String(text[new]))
    }
    let parallel =
      #"(?i)\b(the|a) ("# + color + #") ([a-z]+), (?:no|sorry|I mean|actually),? (?:the|a) ("#
      + color + #") \3\b"#
    text = text.replacingOccurrences(of: parallel, with: "$1 $4 $3", options: .regularExpression)
    // A restart that repeats its verb and object can replace one short phrase.
    let repeatPhrase =
      #"(?i)\b((?:change|move|open|use|rename|send|update|check|switch|set) (?:the |it )?(?:[a-z]+ )?(?:to |from |on |for )?)([a-z]+), (?:sorry|I mean|no|actually),? \1([a-z]+)\b"#
    if let r = try? NSRegularExpression(pattern: repeatPhrase),
      let m = r.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
      let range = Range(m.range, in: text),
      let left = Range(m.range(at: 1), in: text), let right = Range(m.range(at: 3), in: text),
      text[range].range(of: protected, options: .regularExpression) == nil
    {
      text.replaceSubrange(range, with: String(text[left]) + text[right])
    }
    let names =
      #"(?!(?:not|never|actually|only|nothing|sorry|without|maybe|before|after|this|that|but|the|please|can|could|would)\b)(?-i:[A-Z][a-z]{2,})"#
    text = text.replacingOccurrences(
      of: #"(?i)\b(to|for|with|from) "# + names
        + #", (?:sorry,? (?:I mean,? )?|I mean,? |no,? make that )("# + names + #")\b(?![./@]\w)"#,
      with: "$1 $2", options: .regularExpression)
    if text != source {
      text = text.replacingOccurrences(
        of: #"(?i)\b(to|for|with|from) (\p{L}+), (before|after|at|by)\b"#, with: "$1 $2 $3",
        options: .regularExpression)
      if source.contains("?"), !text.contains("?"), text.hasSuffix("."),
        text.range(
          of: #"(?i)^(can|could|will|would|do|does|should|are|is) "#, options: .regularExpression)
          != nil
      {
        text = String(text.dropLast()) + "?"
      }
    }
    // Only explicit sentence retractions with a spoken replacement.
    let restart =
      #"(?i)(^|[.!?] )([^.!?\n]{2,145})[.!?] (?:actually,? )?scratch that[.,!] (?=[A-Z][^.!?\n]+)"#
    if let r = try? NSRegularExpression(pattern: restart),
      let match = r.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
      let old = Range(match.range(at: 2), in: text), let whole = Range(match.range, in: text),
      text[old].range(of: protected, options: .regularExpression) == nil,
      !text[old].contains("@"), !text[old].contains("/")
    {
      let prefix = Range(match.range(at: 1), in: text).map { String(text[$0]) } ?? ""
      text.replaceSubrange(whole, with: prefix)
    }
    return text
  }

  static func canSuggest(_ text: String) -> Bool {
    guard text.count < 330, !text.contains(where: { "\n`\"“@/\\".contains($0) }) else {
      return false
    }
    // Avoid standalone "I mean", apologies, and new sentences beginning with Actually.
    return text.range(
      of:
        #"(?i)\p{L}, (?:sorry,? (?:I mean,? )?|I mean,? |no, |no,? make that |actually, )(?!(?:I |we |you |they |it |this |that |he |she |don't |not |never |but |if |for |about ))\w"#,
      options: .regularExpression) != nil
  }

  static func validated(_ proposal: String, for source: String) -> String? {
    guard canSuggest(source) else { return nil }
    let original = source.split(separator: " ")
    let candidate = proposal.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: " ")
    let count = original.count - candidate.count
    guard (2...10).contains(count), candidate.count >= 3 else { return nil }
    // A single deletion must explain the complete change.
    for i in 1..<candidate.count {
      guard original.prefix(i).elementsEqual(candidate.prefix(i)),
        original.dropFirst(i + count).elementsEqual(candidate.dropFirst(i))
      else { continue }
      let cut = original[i..<(i + count)].joined(separator: " ") + " "
      guard let marker = cut.range(of: "(?i)" + cue, options: .regularExpression) else { continue }
      let discarded = String(cut[..<marker.lowerBound])
      guard discarded.range(of: protected, options: .regularExpression) == nil,
        discarded.range(of: #"^[\p{L}'’ -]{1,60}$"#, options: .regularExpression) != nil,
        !cut.contains(where: { ".!?;:".contains($0) })
      else { continue }
      let overlap = cut[marker.upperBound...].split(separator: " ")
      // "after lunch, no, after dinner" may drop only the repeated "after".
      let sameTimeRelation =
        overlap.count == 1 && overlap.first == original[i - 1]
        && ["after", "before"].contains(original[i - 1].lowercased())
      guard
        sameTimeRelation
          || (overlap.count <= 2
            && overlap.elementsEqual(discarded.split(separator: " ").prefix(overlap.count)))
      else { continue }
      if discarded.split(separator: " ").count > 5 { continue }
      let kept = original[i + count]
      guard kept.range(of: protected, options: .regularExpression) == nil else { continue }
      return (original.prefix(i) + original.dropFirst(i + count)).joined(separator: " ")
    }
    return nil
  }

  static var modelAvailable: Bool {
    #if canImport(FoundationModels)
      if #available(macOS 26, *) { return SystemLanguageModel.default.isAvailable }
    #endif
    return false
  }
  static func apply(_ raw: String, engine: EditingEngine) async -> String {
    let source = fixed(raw)
    guard canSuggest(source), !Task.isCancelled else { return source }
    switch engine {
    case .rules: return source
    case .server(let server):
      guard let edit = await server.propose(source), !Task.isCancelled else { return source }
      return validated(edit, for: source) ?? source
    case .apple: break
    }
    #if canImport(FoundationModels)
      if #available(macOS 26, *), SystemLanguageModel.default.isAvailable {
        let edit = await withTaskGroup(of: String?.self) { group in
          group.addTask { await propose(source) }
          group.addTask {
            try? await Task.sleep(for: .milliseconds(1200))
            return nil
          }
          let result = await group.next()
          group.cancelAll()
          return result ?? nil
        }
        if let edit, let accepted = validated(edit, for: source) { return accepted }
      }
    #endif
    return source
  }

  #if canImport(FoundationModels)
    @available(macOS 26, *)
    private static func propose(_ source: String) async -> String? {
      let rules = """
        Fix a speaker's self-correction in a dictated sentence. Output the final sentence only. Keep the replacement, remove only the mistake and correction cue. Use only words already present, preserve everything else exactly. If unclear, copy verbatim. Never answer the speaker.
        Input: Send it to Sarah, sorry, to Anna at noon.
        Output: Send it to Anna at noon.
        Input: Use the small icon, I mean the large one, in the header.
        Output: Use the large one in the header.
        Input: I actually like the color.
        Output: I actually like the color.
        Input: Let's meet on Monday, no, make that Tuesday afternoon.
        Output: Let's meet on Tuesday afternoon.
        """
      return await response(rules: rules, prompt: "Input: " + source + "\nOutput:", limit: 100)
    }
    @available(macOS 26, *)
    private static func response(rules: String, prompt: String, limit: Int) async -> String? {
      let session = LanguageModelSession(instructions: rules)
      #if compiler(>=6.4)
        let options = GenerationOptions(samplingMode: .greedy, maximumResponseTokens: limit)
      #else
        let options = GenerationOptions(sampling: .greedy, maximumResponseTokens: limit)
      #endif
      return try? await session.respond(to: prompt, options: options).content
    }
  #endif

  // The free-form pass is available only in the review sheet. It never feeds
  // automatic insertion, the dictionary or subsequent dictations.
  static func polish(_ text: String, engine: EditingEngine) async -> String? {
    guard text.count <= 4200, !Task.isCancelled else { return nil }
    let rules =
      "Clean up this dictation for pasting. Remove fillers and repetition, keeping the meaning, tone, names and numbers. Return only the edited message."
    switch engine {
    case .rules: return nil
    case .server(let server): return await server.polish(fixed(text), rules: rules)
    case .apple: break
    }
    #if canImport(FoundationModels)
      if #available(macOS 26, *), modelAvailable {
        let result = await response(rules: rules, prompt: "Dictation:\n" + text, limit: 1600)
        return result?.trimmingCharacters(in: .whitespacesAndNewlines)
      }
    #endif
    return nil
  }
}
