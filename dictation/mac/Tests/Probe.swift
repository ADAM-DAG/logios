import Foundation

@main
struct Probe {
  static func main() async {
    let format = CommandLine.arguments.contains("--format")
    let accurate = CommandLine.arguments.contains("--2b")
    let args = CommandLine.arguments.filter { $0 != "--format" && $0 != "--2b" }
    guard args.count >= 3,
      let route = ["server": Transcriber.Route.server, "mac": .mac, "auto": .auto][args[1]]
    else {
      print("probe server|mac|auto fixture.wav [en|nl|el] [verbatim] [--format] [--2b]")
      exit(2)
    }
    let start = Date()
    do {
      let language = args.count > 3 && args[3] != "verbatim" ? args[3] : ""
      let r = try await Transcriber.transcribe(
        URL(fileURLWithPath: args[2]),
        language: language,
        clean: args.last != "verbatim"
          && (!format || WritingStyle.formatted.serverCleanup(language: language)), route: route,
        accurate: accurate)
      var output = r.text
      if format {
        let vocabulary = try Vocabulary.read()
        let prepared = await vocabulary.prepare(
          r.text, style: .formatted, language: language,
          context: EnglishContext(
            engine: .select(server: ServerEditor.load(), localTranscript: r.local)))
        output = vocabulary.apply(prepared, style: .formatted)
      }
      print(
        r.local ? "mac" : "server", Int(Date().timeIntervalSince(start) * 1000), "ms",
        output)
    } catch {
      print(error)
      exit(1)
    }
  }
}
