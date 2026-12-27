import AVFoundation
import PhotosUI
import Speech
import SwiftUI

// MARK: - Photos

/// A photo on its way to Hermes: sent at a size Hermes can read well, kept in
/// the chat as a small thumbnail.
struct ChatAttachment: Identifiable, Sendable {
    let id = UUID()
    let preview: UIImage
    /// JPEG data URL, long edge 1600 px.
    let dataURL: String
    /// Base64 JPEG, long edge 480 px, saved with the message.
    let thumb: String

    init?(image: UIImage) {
        guard let full = image.fitted(1600).jpegData(compressionQuality: 0.8) else { return nil }
        let small = image.fitted(480)
        guard let thumbData = small.jpegData(compressionQuality: 0.7) else { return nil }
        preview = small
        dataURL = "data:image/jpeg;base64," + full.base64EncodedString()
        thumb = thumbData.base64EncodedString()
    }

    /// Photos picker items, read and shrunk off the main thread.
    static func load(_ items: [PhotosPickerItem]) async -> [ChatAttachment] {
        var out: [ChatAttachment] = []
        for item in items {
            guard let data = try? await item.loadTransferable(type: Data.self) else { continue }
            let made = await Task.detached(priority: .userInitiated) { () -> ChatAttachment? in
                UIImage(data: data).flatMap(ChatAttachment.init(image:))
            }.value
            if let made { out.append(made) }
        }
        return out
    }
}

extension UIImage {
    /// Scaled down so the long edge is at most `edge` pixels, orientation baked in.
    nonisolated func fitted(_ edge: CGFloat) -> UIImage {
        let w = size.width * scale, h = size.height * scale
        let k = min(1, edge / max(w, h, 1))
        let target = CGSize(width: (w * k).rounded(), height: (h * k).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in draw(in: CGRect(origin: .zero, size: target)) }
    }
}

/// A sent photo, decoded once from the thumbnail saved with the message.
struct ChatPhoto: View {
    var base64: String
    @State private var image: UIImage?

    var body: some View {
        Rectangle()
            .fill(Palette.raise2)
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().scaledToFill().transition(.opacity)
                }
            }
            .clipped()
            .task(id: base64) {
                let s = base64
                let decoded = await Task.detached { Data(base64Encoded: s).flatMap(UIImage.init(data:)) }.value
                withAnimation(.easeOut(duration: 0.2)) { image = decoded }
            }
    }
}

// MARK: - Camera

struct CameraPicker: UIViewControllerRepresentable {
    var onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    static var available: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    @MainActor final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onImage(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

// MARK: - Voice

/// Speech stays on the iPhone. The composer only sends text after the user taps Send.
@MainActor @Observable
final class Dictation {
    private(set) var recording = false
    @ObservationIgnored private let engine = AVAudioEngine()
    @ObservationIgnored private var request: SFSpeechAudioBufferRecognitionRequest?
    @ObservationIgnored private var task: SFSpeechRecognitionTask?
    /// Also covers permission prompts. Closing the composer invalidates a pending start.
    @ObservationIgnored private var session: UUID?
    @ObservationIgnored private var heard = false

    enum Failure { case denied, unavailable, needsLocalRecognition }

    /// Starts listening. `onText` gets the whole transcript so far each time it changes;
    /// `onSilentFail` runs when recognition gave up before hearing anything.
    func start(onText: @escaping @MainActor (String) -> Void, onSilentFail: @escaping @MainActor () -> Void = {}) async -> Failure? {
        guard session == nil, !Task.isCancelled else { return nil }
        let current = UUID()
        session = current
        defer { if !recording && session == current { session = nil } }
        let speech = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) }
        }
        guard session == current, !Task.isCancelled else { return nil }
        guard speech else { return .denied }
        guard let recognizer = SFSpeechRecognizer(locale: .current) ?? SFSpeechRecognizer(),
              recognizer.supportsOnDeviceRecognition else { return .needsLocalRecognition }
        let microphone = await AVAudioApplication.requestRecordPermission()
        guard session == current, !Task.isCancelled, UIApplication.shared.applicationState != .background else { return nil }
        guard microphone else { return .denied }
        guard recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else { return .unavailable }

        let audio = AVAudioSession.sharedInstance()
        do {
            try audio.setCategory(.record, mode: .measurement)
            try audio.setActive(true)
        } catch { return .unavailable }
        defer { if !recording { try? audio.setActive(false, options: .notifyOthersOnDeactivation) } }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.requiresOnDeviceRecognition = true

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else { return .unavailable }
        input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.tap(request))
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            return .unavailable
        }

        self.request = request
        heard = false
        task = recognizer.recognitionTask(with: request, resultHandler: Self.results { [weak self] text, ended in
            Task { @MainActor in
                guard let self, self.session == current else { return }
                if let text { self.heard = true; onText(text) }
                if ended {
                    self.stop()
                    if !self.heard { onSilentFail() }
                }
            }
        })
        recording = true
        return nil
    }

    func stop() {
        session = nil
        guard recording else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.cancel()
        request = nil
        task = nil
        recording = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    // The audio tap and recognizer call back on their own threads; these stay off the main actor.
    nonisolated private static func tap(_ request: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in request.append(buffer) }
    }

    nonisolated private static func results(_ deliver: @escaping @Sendable (String?, Bool) -> Void) -> (SFSpeechRecognitionResult?, (any Error)?) -> Void {
        { result, error in deliver(result?.bestTranscription.formattedString, result?.isFinal == true || error != nil) }
    }

}
