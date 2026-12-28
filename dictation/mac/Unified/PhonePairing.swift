import CoreImage.CIFilterBuiltins
import SwiftUI

struct PhoneInvite: Decodable, Sendable {
  let origin: String
  let code: String
  let expires: Int64

  static func request(host: String, archive: URL, home: URL, revoke: Bool) throws -> Self? {
    guard StackInstall.validHost(host) else { throw AppFailure.generationFailed }
    let task = Process()
    task.executableURL = URL(fileURLWithPath: try StackInstall.python())
    task.arguments = ["-I", "-B", "-c", """
      import os, sys
      sys.path.insert(0,sys.argv[1])
      from installer.remote import ssh_base
      host = sys.argv[2]
      command = 'phone-revoke' if sys.argv[3] == 'revoke' else 'phone-pair'
      os.execvp('ssh', [*ssh_base(host, True), host, 'docker exec logios-board-1 logios ' + command])
      """, archive.path, host, revoke ? "revoke" : "pair"]
    try StackInstall.configure(task, host: host, home: home)
    let pipe = Pipe()
    task.standardOutput = pipe
    try task.run()
    var data = Data()
    while let chunk = try pipe.fileHandleForReading.read(upToCount: 4097), !chunk.isEmpty {
      guard data.count + chunk.count <= 4096 else {
        task.terminate()
        throw AppFailure.generationFailed
      }
      data.append(chunk)
    }
    task.waitUntilExit()
    guard task.terminationStatus == 0 else { throw AppFailure.generationFailed }
    if revoke { return nil }
    let invite = try JSONDecoder().decode(Self.self, from: data)
    guard invite.origin.wholeMatch(of: /https:\/\/[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net:8444/) != nil,
          invite.code.wholeMatch(of: /[a-f0-9]{64}/) != nil
    else { throw AppFailure.generationFailed }
    return invite
  }

  func image() throws -> CGImage {
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data("logios-pair:1|\(origin)|\(code)".utf8)
    filter.correctionLevel = "M"
    guard let output = filter.outputImage,
          let image = CIContext().createCGImage(output, from: output.extent)
    else { throw AppFailure.generationFailed }
    return image
  }
}

struct PhonePairing: View {
  let host: String
  let archive: URL
  let home: URL
  @State private var image: CGImage?
  @State private var expiration = Date.distantPast
  @State private var showing = false
  @State private var confirming = false
  @State private var busy = false
  @State private var message = ""

  var body: some View {
    Section("iPhone") {
      HStack {
        Text(message.isEmpty ? "Use Mail and Hermes over Tailscale while your Mac sleeps." : message)
          .foregroundStyle(.secondary)
        Spacer()
        if busy { ProgressView().controlSize(.small) }
        Button("Revoke Access…") { confirming = true }
        Button("Pair iPhone") { request() }.buttonStyle(.borderedProminent)
      }.disabled(busy)
    }
    .confirmationDialog("Disconnect the paired iPhone and cancel any unused code?", isPresented: $confirming) {
      Button("Revoke Access", role: .destructive) { request(revoke: true) }
    }
    .boardSheet(isPresented: $showing, onDismiss: { image = nil }) {
      VStack(spacing: 16) {
        Text("Pair your iPhone").font(.title2.bold())
        Text("Connect to Tailscale on your iPhone, then open Logios and tap Scan QR Code.")
          .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        TimelineView(.periodic(from: .now, by: 1)) { context in
          let seconds = Int(ceil(expiration.timeIntervalSince(context.date)))
          VStack {
            if let image, seconds > 0 {
              Image(decorative: image, scale: 1).interpolation(.none).resizable()
                .frame(width: 248, height: 248).padding(24).background(.white, in: RoundedRectangle(cornerRadius: 16))
              Text("Single use · Expires in \(seconds)s").monospacedDigit()
            } else {
              Text("Code expired").frame(width: 296, height: 296)
            }
          }
        }
        Text(message.isEmpty ? "Scanning replaces the previously paired iPhone." : message)
          .font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center)
        HStack {
          Button("New Code") { request() }
          Spacer()
          Button("Done") { showing = false }.keyboardShortcut(.defaultAction)
        }.disabled(busy)
      }
      .padding(28).frame(width: 400).interactiveDismissDisabled(busy)
    }
  }

  private func request(revoke: Bool = false) {
    busy = true
    message = ""
    image = nil
    Task {
      defer { busy = false }
      do {
        let invite = try await Task.detached { [host, archive, home] in
          try PhoneInvite.request(host: host, archive: archive, home: home, revoke: revoke)
        }.value
        if let invite {
          image = try invite.image()
          expiration = Date(timeIntervalSince1970: Double(invite.expires) / 1000)
          showing = true
        } else {
          message = "iPhone access revoked."
        }
      } catch {
        message = revoke ? "Couldn’t revoke access. Check the server connection." :
          "Couldn’t get a code. Check that private iPhone access is enabled on this server."
      }
    }
  }
}
