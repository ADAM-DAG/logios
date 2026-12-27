import SwiftUI

struct ConnectionView: View {
    var onConnected: (() -> Void)? = nil
    @Environment(\.dismiss) private var dismiss
    @Environment(AppStore.self) private var store
    @State private var address = Shared.defaults.string(forKey: "server") ?? ""
    @State private var key = ""
    @State private var message = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://server.example.org", text: $address)
                        .accessibilityLabel("Server address")
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Access key", text: $key)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                } footer: {
                    Text("Enter the private HTTPS address of your Logios dashboard. On the server, run python3 logios.py key in the Logios folder. Keep the key private.")
                }
                Button(busy ? "Connecting…" : "Connect") {
                    busy = true
                    message = ""
                    Task {
                        defer { busy = false }
                        do {
                            try await Pairing.connect(address.trimmingCharacters(in: .whitespacesAndNewlines), key.trimmingCharacters(in: .whitespacesAndNewlines))
                            Push.registerIfAllowed()
                            if let onConnected {
                                onConnected()
                            } else {
                                await store.refresh()
                                dismiss()
                            }
                        } catch {
                            message = error.localizedDescription
                            Haptics.error()
                        }
                    }
                }.disabled(key.isEmpty || address.isEmpty)
                if !message.isEmpty { Text(message).foregroundStyle(.secondary) }
            }.disabled(busy)
            .navigationTitle("Connect to Logios")
        }
    }
}
