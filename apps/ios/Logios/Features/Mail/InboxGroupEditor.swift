import SwiftUI

struct InboxGroupEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let inbox: Inbox
    @State var group: Inbox.Group
    @State private var saving = false
    @State private var error: String?
    @State private var confirmRemoval = false

    private var existing: Bool { inbox.groups?.contains { $0.id == group.id } == true }
    private var name: String { group.name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Group name", text: $group.name)
                Section("Inboxes") {
                    ForEach(inbox.boxes) { box in
                        Button {
                            Haptics.selection()
                            if group.accounts.contains(box.id) {
                                group.accounts.removeAll { $0 == box.id }
                            } else {
                                group.accounts.append(box.id)
                            }
                        } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(box.label)
                                    if box.label != box.user {
                                        Text(box.user).font(.footnote).foregroundStyle(Palette.t2)
                                    }
                                }
                                Spacer()
                                if group.accounts.contains(box.id) { Image(systemName: "checkmark") }
                            }
                        }
                        .accessibilityAddTraits(group.accounts.contains(box.id) ? .isSelected : [])
                    }
                }
                if existing {
                    Button("Remove group", role: .destructive) { confirmRemoval = true }
                        .confirmationDialog("Remove this group? Your inboxes stay connected.", isPresented: $confirmRemoval, titleVisibility: .visible) {
                            Button("Remove group", role: .destructive) { save(removing: true) }
                        }
                }
                if let error { Text(error).font(.footnote).foregroundStyle(Palette.warn) }
            }
            .navigationTitle(existing ? "Edit group" : "New group")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", systemImage: "xmark") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", systemImage: "checkmark") { save(removing: false) }
                        .disabled(name.isEmpty || name.count > 48 || group.accounts.isEmpty)
                }
            }
            .disabled(saving)
        }
        .interactiveDismissDisabled(saving)
    }

    private func save(removing: Bool) {
        guard !saving, let previous = inbox.groups else { return }
        group.name = name
        let updated = inbox.updating(group, removing: removing)
        saving = true
        Task {
            defer { saving = false }
            do {
                store.inbox.groups = try await store.api.saveGroups(updated, previous: previous)
                if !removing {
                    store.inboxFilter = .group(group.id)
                } else if store.inboxFilter == .group(group.id) {
                    store.inboxFilter = nil
                }
                Haptics.success()
                dismiss()
            } catch {
                Haptics.error()
                self.error = error.localizedDescription
                await store.loadInbox()
            }
        }
    }
}
