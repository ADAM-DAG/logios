import AVFoundation
import AudioToolbox
import IOKit

struct Microphone: Equatable {
  let id: String
  let name: String
  let transport: UInt32

  static func list() -> [Microphone] {
    AVCaptureDevice.DiscoverySession(
      deviceTypes: [.microphone], mediaType: .audio, position: .unspecified
    ).devices
      .filter { $0.isConnected }.map {
        Microphone(
          id: $0.uniqueID, name: $0.localizedName, transport: UInt32(bitPattern: $0.transportType))
      }
  }
  static var lidClosed: Bool {
    let service = IOServiceGetMatchingService(
      kIOMainPortDefault, IOServiceMatching("IOPMrootDomain"))
    guard service != 0 else { return false }
    defer { IOObjectRelease(service) }
    return IORegistryEntryCreateCFProperty(
      service, "AppleClamshellState" as CFString, kCFAllocatorDefault, 0)?.takeRetainedValue()
      as? Bool ?? false
  }
  static func resolve(_ selection: String, devices: [Microphone], system: String?, closed: Bool)
    -> Microphone?
  {
    let current = devices.first { $0.id == system }
    if selection == "system" { return current }
    if selection != "auto" { return devices.first { $0.id == selection } }
    if !closed, let current,
      [kAudioDeviceTransportTypeBluetooth, kAudioDeviceTransportTypeBluetoothLE].contains(
        current.transport),
      let builtin = devices.first(where: { $0.transport == kAudioDeviceTransportTypeBuiltIn })
    {
      return builtin
    }
    return current
  }
  static func selected(_ selection: String, devices: [Microphone]) -> Microphone? {
    resolve(
      selection, devices: devices, system: AVCaptureDevice.default(for: .audio)?.uniqueID,
      closed: lidClosed)
  }
}

// AudioQueue delivers interleaved little-endian 16 kHz mono frames on a
// serial queue. Only the small meter snapshot crosses to the UI during use.
struct VoiceBuffer {
  static let rate = 16000
  static let limit = rate * 295
  private(set) var samples = Data()
  private(set) var peak = 0
  private(set) var level = 0.0
  var seconds: Double { Double(samples.count) / Double(Self.rate * 2) }
  var full: Bool { samples.count >= Self.limit * 2 }

  mutating func append(_ bytes: UnsafeRawBufferPointer) {
    let count = min(bytes.count / 2, Self.limit - samples.count / 2)
    guard count > 0 else { return }
    var energy = 0.0
    for i in 0..<count {
      let value = Int(bytes.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))
      peak = max(peak, abs(value))
      energy += Double(value * value)
    }
    level = sqrt(energy / Double(count)) / 32768
    samples.append(contentsOf: bytes.prefix(count * 2))
  }

  func wav() -> Data {
    // Limit gain to 12 dB. Never trim pauses or cut below a noise gate.
    let gain = min(4.0, Double(24576) / Double(max(peak, 1)))
    var data = Data("RIFF".utf8)
    func write<T: FixedWidthInteger>(_ x: T) {
      withUnsafeBytes(of: x.littleEndian) { data.append(contentsOf: $0) }
    }
    write(UInt32(samples.count + 36))
    data.append(Data("WAVEfmt ".utf8))
    write(UInt32(16))
    write(UInt16(1))
    write(UInt16(1))
    write(UInt32(Self.rate))
    write(UInt32(Self.rate * 2))
    write(UInt16(2))
    write(UInt16(16))
    data.append(Data("data".utf8))
    write(UInt32(samples.count))
    data.append(samples)
    if gain > 1 {
      data.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) in
        let frames = bytes.bindMemory(to: Int16.self)
        for i in 22..<frames.count { frames[i] = Int16(Double(frames[i]) * gain) }
      }
    }
    return data
  }
}

@MainActor final class Capture {
  // All reads and writes to audio occur on this queue, including the final drain.
  private final class Sink: @unchecked Sendable {
    let queue = DispatchQueue(label: "app.logios.capture", qos: .userInitiated)
    var audio = VoiceBuffer()
    var failed = false
  }
  private let sink = Sink()
  private var input: AudioQueueRef?
  let microphone: Microphone
  let started = ProcessInfo.processInfo.systemUptime
  var elapsed: Double { ProcessInfo.processInfo.systemUptime - started }
  var meter: (seconds: Double, level: Double, failed: Bool) {
    sink.queue.sync { (sink.audio.seconds, sink.audio.level, sink.failed) }
  }
  init(_ microphone: Microphone) throws {
    self.microphone = microphone
    var description = AudioStreamBasicDescription(
      mSampleRate: 16000, mFormatID: kAudioFormatLinearPCM,
      mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, mBytesPerPacket: 2,
      mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1, mBitsPerChannel: 16,
      mReserved: 0)
    let sink = self.sink
    let status = AudioQueueNewInputWithDispatchQueue(&input, &description, 0, sink.queue) {
      @Sendable queue, buffer, _, _, _ in
      guard buffer.pointee.mAudioDataByteSize > 0 else { return }
      let bytes = UnsafeRawBufferPointer(
        start: buffer.pointee.mAudioData, count: Int(buffer.pointee.mAudioDataByteSize))
      sink.audio.append(bytes)
      if !sink.audio.full && AudioQueueEnqueueBuffer(queue, buffer, 0, nil) != noErr {
        sink.failed = true
      }
    }
    guard status == noErr, let input else { throw DictationError.failed }
    do {
      let uid = microphone.id as CFString
      var raw = Unmanaged.passUnretained(uid)
      let bound = withExtendedLifetime(uid) {
        AudioQueueSetProperty(
          input, kAudioQueueProperty_CurrentDevice, &raw, UInt32(MemoryLayout.size(ofValue: raw)))
      }
      guard bound == noErr else { throw DictationError.failed }
      for _ in 0..<6 {
        var buffer: AudioQueueBufferRef?
        guard AudioQueueAllocateBuffer(input, 640, &buffer) == noErr, let buffer,
          AudioQueueEnqueueBuffer(input, buffer, 0, nil) == noErr
        else { throw DictationError.failed }
      }
    } catch {
      AudioQueueDispose(input, true)
      self.input = nil
      throw error
    }
  }
  func start() throws {
    guard let input, AudioQueueStart(input, nil) == noErr else {
      _ = stop()
      throw DictationError.failed
    }
  }
  func snapshot() -> VoiceBuffer {
    sink.queue.sync { sink.audio }
  }

  func stop() -> VoiceBuffer {
    if let input {
      AudioQueueStop(input, true)
      AudioQueueDispose(input, true)
      self.input = nil
    }
    return sink.queue.sync { sink.audio }
  }
}
