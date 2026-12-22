import Foundation

/// Local opt-in test data. A single atomic file keeps the WAV and the matching
/// transcript together. No temporary copy lives outside the private directory.
struct TestSample: Codable, Sendable {
  let recorded: Date
  let audio: Data
  let duration: Double
  let language: String
  let style: String
  let version: String
  var recognizer: String?
  var transcript: String?
  var editor: String?
  var draft: String?
  var output: String?
  var status: String?
  var recognitionMS: Int?
  var editingMS: Int?
}

@MainActor final class TestSamples {
  static let key = "testSampleSession"
  static let deadline = "testSampleDeadline"
  private let prefs: UserDefaults
  let directory: URL
  private let limit: Int
  private(set) var warning: String?
  var session: String? {
    guard prefs.double(forKey: Self.deadline) > Date().timeIntervalSince1970 else { return nil }
    return prefs.string(forKey: Self.key).flatMap { UUID(uuidString: $0)?.uuidString }
  }
  var enabled: Bool { session != nil }
  init(
    prefs: UserDefaults = .standard,
    directory: URL = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent(
        "Library/Application Support/Logios Dictation/Test Samples.noindex", isDirectory: true),
    limit: Int = 512 * 1024 * 1024
  ) {
    self.prefs = prefs
    self.directory = directory
    self.limit = limit
  }

  func setEnabled(_ on: Bool) {
    if on {
      prefs.set(UUID().uuidString, forKey: Self.key)
      prefs.set(Date().addingTimeInterval(7 * 86400).timeIntervalSince1970, forKey: Self.deadline)
    } else {
      prefs.removeObject(forKey: Self.deadline)
      prefs.removeObject(forKey: Self.key)
    }
    warning = nil
  }

  private func files() throws -> [(url: URL, date: Date, size: Int)] {
    let fm = FileManager.default
    guard fm.fileExists(atPath: directory.path) else { return [] }
    let attrs = try fm.attributesOfItem(atPath: directory.path)
    guard attrs[.type] as? FileAttributeType == .typeDirectory,
      (attrs[.ownerAccountID] as? NSNumber)?.uint32Value == getuid()
    else { throw CocoaError(.fileReadNoPermission) }
    let keys: Set<URLResourceKey> = [
      .isRegularFileKey, .isSymbolicLinkKey, .contentModificationDateKey, .fileSizeKey,
    ]
    return try fm.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
      .compactMap { url in
        guard url.pathExtension == "logiossample",
          UUID(uuidString: url.deletingPathExtension().lastPathComponent) != nil
        else { return nil }
        let info = try url.resourceValues(forKeys: keys)
        guard info.isRegularFile == true, info.isSymbolicLink != true,
          let date = info.contentModificationDate, let size = info.fileSize
        else { return nil }
        return (url, date, size)
      }.sorted { $0.date < $1.date }
  }

  private func prune(now: Date, reserving: Int = 0, all: Bool = false) throws {
    let items = try files()
    var total = items.reduce(reserving) { $0 + $1.size }
    for item in items where all || now.timeIntervalSince(item.date) >= 7 * 86400 || total > limit {
      try FileManager.default.removeItem(at: item.url)
      total -= item.size
    }
  }

  func expire(now: Date = Date()) {
    do { try prune(now: now) } catch { warning = "Could not expire old samples" }
  }

  func clear() throws {
    // Invalidate any in-flight recording even if collection stays on.
    if enabled { prefs.set(UUID().uuidString, forKey: Self.key) }
    try prune(now: Date(), all: true)
    warning = nil
  }

  func save(_ sample: TestSample, session id: String?) {
    guard let id, id == session, !Task.isCancelled else { return }
    do {
      let encoder = PropertyListEncoder()
      encoder.outputFormat = .binary
      let data = try encoder.encode(sample)
      guard data.count <= limit else { throw CocoaError(.fileWriteOutOfSpace) }
      let fm = FileManager.default
      var folder = directory
      try fm.createDirectory(
        at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
      try prune(now: Date(), reserving: data.count)
      try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder.path)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try folder.setResourceValues(values)
      let file = folder.appendingPathComponent(UUID().uuidString + ".logiossample")
      try data.write(to: file, options: [.atomic])
      try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
      warning = nil
    } catch { warning = "Could not save test sample" }
  }
}
