import Foundation

struct EnglishContext {
  var appID = ""
  var identifiers: [String] = []
  var engine: EditingEngine = .rules
  var punctuate = true
  var preview: Punctuation.Preview?
  var rewrite = false

  static func supported(style: WritingStyle, language: String) -> Bool {
    language == "en" && (style == .formatted || style == .casual)
  }

  /// Extract only likely code identifiers. Never store neighboring prose.
  static func terms(_ text: String) -> [String] {
    guard
      text.range(
        of:
          #"(?i)\b(password|passphrase|secret|bearer|token|api[_ -]?key|authorization|private key)\b"#,
        options: .regularExpression) == nil
    else { return [] }
    let pattern =
      #"(?<![\w/@.-])[A-Za-z][A-Za-z_]{3,37}(?:\.(?:swift|dart|tsx?|jsx?|json|py|go|rs|kt|css|html|yaml))?(?![\w/@-]|\.\w)"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
    let values = regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap {
      match -> String? in
      let value = (text as NSString).substring(with: match.range)
      guard
        value.range(of: #"[a-z][A-Z]|[a-z]_[a-z]|\.[a-z]+$"#, options: .regularExpression) != nil,
        value.range(
          of: #"(?i)secret|token|password|apiKey|credential|privateKey"#,
          options: .regularExpression) == nil
      else { return nil }
      return value
    }
    return Array(Set(values.suffix(24))).sorted()
  }

  private func adapt(_ text: String) -> String {
    var candidates = [String: Set<String>]()
    for term in identifiers {
      let spoken = term.replacingOccurrences(
        of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression
      )
      .replacingOccurrences(of: "_", with: " ").replacingOccurrences(of: ".", with: " dot ")
      .lowercased()
      for key in [spoken, term.lowercased()] {
        candidates[key, default: []].insert(term)
      }
    }
    let entries = candidates.compactMap { key, values -> Entry? in
      guard values.count == 1, let word = values.first, key == word.lowercased() else { return nil }
      let aliases = candidates.compactMap { phrase, matches in
        matches.count == 1 && matches.contains(word) && key != phrase ? phrase : nil
      }
      return Entry(spelling: word, aliases: aliases)
    }
    guard !entries.isEmpty, let names = try? Vocabulary(entries) else { return text }
    return names.apply(text, style: .clean)
  }

  private func technical(_ source: String) -> String {
    let codeApps = [
      "com.t3tools.t3code", "com.apple.dt.Xcode", "com.microsoft.VSCode",
      "com.todesktop.230313mzl4w4u92", "com.jetbrains.intellij", "com.google.android.studio",
    ]
    let evidence =
      #"(?i)\b(repo|repository|pull request|commit|compiler|codebase|flutter (?:app|project|build|test|widget|package)|xcode|swiftui|typescript|endpoint|backend|frontend|deployment|docker|github|unit tests?|source code|iOS app|android app|API|npm|webhook|database|server|git branch|code editor)\b"#
    guard codeApps.contains(appID) || source.range(of: evidence, options: .regularExpression) != nil
    else { return source }
    let replacements = [
      ("sub threads", "subthreads"), ("t three code", "T3 Code"), ("t3 code", "T3 Code"),
      ("x code", "Xcode"),
      ("swift ui", "SwiftUI"), ("type script", "TypeScript"),
      ("java script", "JavaScript"), ("git hub", "GitHub"), ("i o s", "iOS"), ("mac os", "macOS"),
      ("web hook", "webhook"),
      ("a p i", "API"), ("post gres", "Postgres"), ("node dot js", "Node.js"),
      ("docker compose", "Docker Compose"), ("firebase", "Firebase"), ("supabase", "Supabase"),
      ("test flight", "TestFlight"), ("nginx", "NGINX"),
    ]
    var text = source.replacingOccurrences(
      of: #"(?i)\bflutter(?= (?:app|project|build|test|widget|package|SDK)\b)"#, with: "Flutter",
      options: .regularExpression)
    if source.range(of: #"(?i)\b(emails?|inbox|smtp|imap)\b"#, options: .regularExpression) != nil {
      text = text.replacingOccurrences(
        of: #"(?i)\bmale server\b"#, with: "mail server", options: .regularExpression)
    }
    for (phrase, spelling) in replacements {
      text = text.replacingOccurrences(
        of: #"(?i)(?<![\w@./-])"# + phrase + #"(?![\w@/-]|\.\w)"#, with: spelling,
        options: .regularExpression)
    }
    return text
  }

  // Recognize a sequence even if ASR missed punctuation between items.
  // Never renumber gaps, or infer a first item from arbitrary preceding prose.
  private func numberedList(_ source: String) -> String? {
    guard !source.contains(where: { "`\"“@".contains($0) }) else { return nil }
    let ordinal = [
      "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
    ]
    let cardinal = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
    let values = cardinal.joined(separator: "|") + #"|\d{1,2}"#
    let boundary = #"(?:^|(?<=[.!?:,])\s+)"#
    let action =
      #"(?=(?:please|verify|check|fix|review|send|call|buy|add|make|look|update|test|improve|do|let's|I want|we need|you should)\b)"#
    let ordinals = ordinal.joined(separator: "|")
    let explicit = #"(?<![\w/.@-])number (\#(values))[,.:]?\s+"#
    let paused = #"\#(boundary)(\#(ordinals)|\#(values))[,.:]\s+"#
    let spoken = #"(?<![\w/.@-])(\#(ordinals)|\#(values))\s+\#(action)"#
    let pattern = #"(?i)(?:\#(explicit)|\#(paused)|\#(spoken))"#
    guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
    let raw = source as NSString
    let matches = regex.matches(in: source, range: NSRange(location: 0, length: raw.length))
    guard matches.count >= 2 else { return nil }
    var starts = [(marker: Int, body: Int)]()
    for m in matches {
      guard let range = (1...3).map({ m.range(at: $0) }).first(where: { $0.location != NSNotFound })
      else { return nil }
      let key = raw.substring(with: range).lowercased()
      let number =
        (ordinal.firstIndex(of: key) ?? cardinal.firstIndex(of: key)).map { $0 + 1 } ?? Int(key)
      let prefix = raw.substring(to: m.range.location).trimmingCharacters(
        in: .whitespacesAndNewlines)
      if starts.isEmpty, number == 1, !prefix.isEmpty,
        !".!?:,".contains(prefix.last ?? " "),
        prefix.range(
          of: #"(?i)\b(?:list|tasks|steps|things|items|points)$"#, options: .regularExpression)
          == nil
      {
        return nil
      }
      var body = NSMaxRange(m.range)
      if m.range(at: 1).location != NSNotFound {
        // References to order numbers, seats, etc. aren't instructions.
        guard
          prefix.range(
            of:
              #"(?i)\b(order|phone|invoice|ticket|room|seat|serial|reference|tracking|bus|flight|account|part|page|version|option|choice|player|model)\s*$"#,
            options: .regularExpression) == nil
        else { return nil }
        let rest = raw.substring(from: body)
        if let isCue = rest.range(
          of: #"(?i)^is[:,]? (?:to |(?=I |we |you ))"#, options: .regularExpression)
        {
          body += NSRange(isCue, in: rest).length
        } else if rest.lowercased().hasPrefix("is ") {
          return nil
        }
      }
      if starts.isEmpty, number == 2, m.range(at: 1).location != NSNotFound,
        let cue = prefix.range(
          of:
            #"(?i)(?:^|(?<=[.!?])\s+)(?:what I want you to do is|the first (?:thing|task|step) is|I need you to)\b"#,
          options: [.regularExpression, .backwards])
      {
        let start = NSRange(cue, in: prefix).location
        starts.append((start, start))
      }
      guard number == starts.count + 1 else { return nil }
      starts.append((m.range.location, body))
    }
    let intro = raw.substring(to: starts[0].marker).trimmingCharacters(in: .whitespacesAndNewlines)
    var lines = [String]()
    if !intro.isEmpty {
      lines.append(intro.hasSuffix(",") ? String(intro.dropLast()) + ":" : intro)
    }
    for (index, item) in starts.enumerated() {
      let end = index + 1 == starts.count ? raw.length : starts[index + 1].marker
      guard end > item.body else { return nil }
      var text = raw.substring(with: NSRange(location: item.body, length: end - item.body))
        .trimmingCharacters(in: .whitespacesAndNewlines)
      guard text.first?.isLetter == true else { return nil }
      if text.hasSuffix(",") { text.removeLast() }
      if index + 1 < starts.count && text.split(separator: " ").count > 5,
        text.last?.isLetter == true
      {
        text += "."
      }
      if index == starts.count - 1,
        let boundary = text.range(
          of:
            #"(?<=[.!?]) (?=(?:You can|After that|Once you're done|That's all|Thanks|Let me know|Feel free)\b)"#,
          options: .regularExpression)
      {
        text.replaceSubrange(boundary, with: "\n\n")
      }
      lines.append("\(index+1). " + capitalizedStart(text))
    }
    return lines.joined(separator: "\n")
  }

  func layout(_ source: String) -> String {
    // Explicit line commands already have their own layout in WritingStyle.
    guard
      source.range(
        of: #"(?i)\b(new paragraph|new line|bullet point)\b"#, options: .regularExpression) == nil
    else { return source }
    if let list = numberedList(source) { return list }
    let text = source
    if text.contains("\n") { return text }
    if let salutation = text.range(
      of: #"(?i)^(?:hi|hey|hello|dear) [\p{L}'-]{2,28}, "#, options: .regularExpression),
      text.count > 42
    {
      let body = String(text[salutation.upperBound...])
      let closing = body.replacingOccurrences(
        of: #"(?i)([.!?]) (thanks|best regards|kind regards|cheers), (\p{L}+)[.!]?$"#,
        with: "$1\n\n$2,\n$3", options: .regularExpression)
      return String(text[salutation].dropLast()) + "\n\n" + capitalizedStart(closing)
    }
    guard text.split(separator: " ").count >= 50 else { return text }
    var words = 0
    var remaining = text.split(separator: " ").count
    var result = ""
    for token in text.split(separator: " ") {
      if !result.isEmpty {
        let boundary =
          words >= 20 && remaining >= 16
          && (result.hasSuffix(".") || result.hasSuffix("?") || result.hasSuffix("!"))
          && token.first?.isUppercase == true
        result += boundary ? "\n\n" : " "
        if boundary { words = 0 }
      }
      result += token
      words += 1
      remaining -= 1
    }
    return result
  }

  private func capitalizedStart(_ value: String) -> String {
    guard let first = value.first,
      !value.prefix(while: { !$0.isWhitespace }).contains("/"),
      !value.prefix(while: { $0.isLetter }).dropFirst().contains(where: \.isUppercase),
      !identifiers.contains(where: { value.hasPrefix($0) })
    else { return value }
    return first.uppercased() + value.dropFirst()
  }

  func edit(_ source: String) async -> String {
    await review(source).text
  }

  func review(_ source: String) async -> Punctuation.Outcome {
    guard !source.contains("`"), !source.contains("://") else { return .init(text: source) }
    let repaired = await Corrections.apply(source, engine: engine)
    var result = Punctuation.Outcome(text: repaired)
    if punctuate, case .server(let server) = engine {
      let prepared = Punctuation.prepared(repaired)
      var decision: Rewrite.Decision?
      var proposal: String?
      if rewrite, Punctuation.eligible(prepared.replacingOccurrences(of: "\n", with: " ")),
        !Task.isCancelled
      {
        // Format spoken lists first. Keep local identifiers and dictionary entries off the server.
        var input = layout(prepared)
        if input.contains("\n2. ") {
          input = input.replacingOccurrences(
            of: #"(?<=\p{Ll}) (?=You can (?:start|use|begin)\b)"#, with: ".\n\n",
            options: .regularExpression
          )
          .replacingOccurrences(
            of: #"(?i)\bsub threads\b"#, with: "subthreads", options: .regularExpression
          )
          .replacingOccurrences(
            of: #"(?<=\p{Ll}) To (?=do )"#, with: " to ", options: .regularExpression)
        }
        if !Rewrite.fits(input) {
          decision = .tooLong
        } else if let draft = await server.rewrite(input) {
          let candidate = Rewrite.preserveIntroduction(draft, for: input)
          if Rewrite.acceptable(candidate, for: input) {
            return .init(text: adapt(technical(candidate)), rewrite: .used, proposal: draft)
          }
          decision = .changed
          proposal = draft
        } else {
          decision = .unavailable
        }
      }
      result = await Punctuation.process(prepared, preview: preview, suggest: server.punctuate)
      result.rewrite = decision
      result.proposal = proposal
    }
    result.text = layout(adapt(technical(result.text)))
    return result
  }
}
