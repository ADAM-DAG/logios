import AVFoundation
import SwiftUI
import VisionKit

struct ConnectionView: View {
    var onConnected: (() -> Void)? = nil
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var delegate: AppDelegate
    @State private var address = Shared.defaults.string(forKey: "server") ?? ""
    @State private var key = ""
    @State private var message = ""
    @State private var busy = false
    @State private var scanning = false
    @State private var denied = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                Spacer()
                LogiosMark(size: 60).accessibilityHidden(true)
                Text("Pair your iPhone").font(.largeTitle.bold())
                Text("On your Mac, open Logios and choose **Settings → Machines & Stats → Pair iPhone**.")
                    .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                Text("Keep Tailscale on. Once paired, you can use Mail and Hermes with your Mac asleep.")
                    .font(.subheadline).foregroundStyle(.secondary)
                Spacer()
                feedback
                if denied {
                    Button("Open Camera Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                }
                Button { startScan() } label: {
                    Label(busy ? "Connecting…" : "Scan QR Code", systemImage: "qrcode.viewfinder")
                        .font(.headline).frame(maxWidth: .infinity).padding(.vertical, 9)
                }
                .buttonStyle(.borderedProminent).tint(.white).foregroundStyle(.black)
                NavigationLink("Connect manually") { manual }.font(.subheadline)
            }
            .padding(.horizontal, 32).padding(.bottom, 30)
            .multilineTextAlignment(.center)
            .background(Palette.bg.ignoresSafeArea())
            .disabled(busy)
            .toolbar {
                if onConnected == nil {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                }
            }
            .sheet(isPresented: $scanning) {
                NavigationStack {
                    CodeScanner { payload in
                        scanning = false
                        if let payload { connect(payload) }
                        else { message = "Camera unavailable. Try scanning again." }
                    }
                    .navigationTitle("Scan the code on your Mac")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { scanning = false } }
                    }
                }
            }
        }
        .interactiveDismissDisabled(busy)
    }

    @ViewBuilder private var feedback: some View {
        if !message.isEmpty { Text(message).font(.footnote).foregroundStyle(.secondary) }
    }

    private var manual: some View {
        Form {
            Section {
                TextField("https://server.example.org", text: $address)
                    .accessibilityLabel("Server address")
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Access key", text: $key)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            } footer: {
                Text("For dashboards with a private HTTPS address and an access key. For Tailscale pairing, go back and scan the code.")
            }
            Button(busy ? "Connecting…" : "Connect") { connect(nil) }
                .disabled(key.isEmpty || address.isEmpty)
            feedback
        }.disabled(busy).navigationTitle("Connect manually")
            .onAppear { message = "" }
            .onDisappear { message = ""; key = "" }
    }

    private func startScan() {
        denied = false
        message = ""
        guard DataScannerViewController.isSupported else {
            message = "This device doesn’t support camera scanning."
            return
        }
        Task {
            if await AVCaptureDevice.requestAccess(for: .video) {
                scanning = true
            } else {
                denied = true
                message = "Allow camera access to scan your code."
            }
        }
    }

    private func connect(_ payload: String?) {
        guard !busy else { return }
        busy = true
        message = ""
        Task {
            defer { busy = false }
            do {
                if let payload { try await Pairing.scan(payload) }
                else {
                    try await Pairing.connect(address.trimmingCharacters(in: .whitespacesAndNewlines),
                                              key.trimmingCharacters(in: .whitespacesAndNewlines))
                }
                delegate.connected()
                Push.registerIfAllowed()
                if let onConnected { onConnected() }
                else { dismiss() }
            } catch {
                message = (error as? Pairing.ConnectionError)?.reason
                    ?? "Couldn’t reach Logios. Check that Tailscale is connected and try again."
                Haptics.error()
            }
        }
    }
}

private struct CodeScanner: UIViewControllerRepresentable {
    let finish: (String?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(finish) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                                recognizesMultipleItems: false, isHighlightingEnabled: true)
        let delegate = context.coordinator
        scanner.delegate = delegate
        Task { @MainActor in
            do { try scanner.startScanning() } catch { delegate.complete(nil) }
        }
        return scanner
    }
    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {}
    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
        coordinator.finish = nil
        scanner.stopScanning()
    }

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var finish: ((String?) -> Void)?
        init(_ finish: @escaping (String?) -> Void) { self.finish = finish }
        func complete(_ value: String?) {
            defer { finish = nil }
            finish?(value)
        }
        func dataScanner(_ scanner: DataScannerViewController, didAdd items: [RecognizedItem],
                         allItems: [RecognizedItem]) {
            for case .barcode(let barcode) in items {
                if let value = barcode.payloadStringValue { complete(value); break }
            }
        }
        func dataScanner(_ scanner: DataScannerViewController,
                         becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable) {
            complete(nil)
        }
    }
}
