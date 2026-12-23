import SwiftUI

struct ConnectionView: View {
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
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Access key", text: $key)
                } footer: {
                    Text("Use your private HTTPS address. Run python3 logios.py key on the server to get your access key.")
                }
                Button(busy ? "Connecting…" : "Connect") {
                    busy = true
                    Task {
                        defer { busy = false }
                        do {
                            try await Pairing.connect(address, key.trimmingCharacters(in: .whitespacesAndNewlines))
                            Push.registerIfAllowed()
                            await store.refresh()
                            dismiss()
                        } catch { message = error.localizedDescription }
                    }
                }.disabled(busy || key.isEmpty || address.isEmpty)
                if !message.isEmpty { Text(message).foregroundStyle(.secondary) }
            }.navigationTitle("Connect to Logios")
        }
    }
}
