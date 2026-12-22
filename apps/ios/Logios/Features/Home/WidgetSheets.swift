import SwiftUI

/// One widget: its picture, its size on Home, a change by Hermes, off Home or gone.
struct WidgetSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var id: String
    @State var changing: Bool
    @State private var request = ""
    @State private var confirmingDelete = false
    @FocusState private var focused: Bool

    var body: some View {
        let board = store.widgets
        let widget = board.widget(id)
        let slot = board.slot(id)
        let size = slot?.size ?? .medium
        NavigationStack {
            List {
                Section {
                    WidgetTileContent(id: id, size: size)
                        .aspectRatio(size.aspect, contentMode: .fit)
                        .frame(maxWidth: size == .small ? 200 : .infinity)
                        .frame(maxWidth: .infinity)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                        .animation(Motion.smooth, value: size)
                }

                if slot != nil {
                    Section {
                        Picker("Size", selection: Binding(get: { size }, set: { board.resize(id, $0) })) {
                            ForEach(WidgetSize.allCases) { Text($0.title).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                    }
                }

                Section {
                    if changing {
                        AskField(placeholder: "What should change?", text: $request, focused: $focused) { text in
                            board.ask(text, widget: id)
                            dismiss()
                        }
                    } else {
                        Button("Change with Hermes…", systemImage: "bubble.left") {
                            Haptics.tap()
                            withAnimation(Motion.snappy) { changing = true }
                            focused = true
                        }
                        .disabled(board.run(changing: id) != nil)
                    }
                }

                Section {
                    if slot != nil {
                        Button("Remove from Home", systemImage: "minus.circle") {
                            board.remove(id)
                            dismiss()
                        }
                    } else {
                        Button("Add to Home", systemImage: "plus.circle") {
                            board.add(id)
                            dismiss()
                        }
                    }
                    Button("Delete widget", systemImage: "trash", role: .destructive) {
                        Haptics.tap()
                        confirmingDelete = true
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .navigationTitle(widget?.title ?? "Widget")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", systemImage: "checkmark") { dismiss() }
                }
            }
            .confirmationDialog("Delete \(widget?.title ?? "this widget")?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button("Delete widget", role: .destructive) {
                    board.delete(id)
                    dismiss()
                }
            } message: {
                Text("It goes from the board and from your iPhone's Home Screen.")
            }
        }
        .onAppear { if changing { focused = true } }
        .onChange(of: board.widget(id) == nil) { _, gone in if gone { dismiss() } }
    }
}

/// The "+" while editing Home: widgets Hermes made that aren't on Home, and a line to ask for a new one.
struct AddWidgetSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var request = ""
    @FocusState private var focused: Bool

    var body: some View {
        let board = store.widgets
        let hidden = board.hidden
        NavigationStack {
            List {
                Section {
                    AskField(placeholder: "Ask Hermes for a widget", text: $request, focused: $focused) { text in
                        board.ask(text)
                        dismiss()
                    }
                }

                if !hidden.isEmpty {
                    Section("Not on Home") {
                        ForEach(hidden) { w in
                            Button {
                                board.add(w.id)
                            } label: {
                                HStack(spacing: 14) {
                                    WidgetPicture(id: w.id, size: .small, radius: Radius.control, live: false)
                                        .frame(width: 48, height: 48)
                                    Text(w.title).font(.body).foregroundStyle(Palette.t1).lineLimit(2)
                                    Spacer(minLength: 8)
                                    Image(systemName: "plus.circle.fill")
                                        .font(.system(size: 22))
                                        .foregroundStyle(Palette.t2)
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .transition(.opacity)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .animation(Motion.smooth, value: hidden.map(\.id))
            .navigationTitle("Add widget")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", systemImage: "checkmark") { dismiss() }
                }
            }
        }
    }
}

/// A line to Hermes with the composer's send button.
private struct AskField: View {
    var placeholder: String
    @Binding var text: String
    var focused: FocusState<Bool>.Binding
    var send: (String) -> Void

    var body: some View {
        let ready = !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        HStack(alignment: .bottom, spacing: 10) {
            TextField(placeholder, text: $text, axis: .vertical)
                .font(.body)
                .lineLimit(1...5)
                .focused(focused)
                .submitLabel(.send)
                .onSubmit { if ready { send(text) } }
                .padding(.vertical, 7)
            Button {
                Haptics.tap()
                send(text)
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(ready ? .black : Palette.t3)
                    .frame(width: 34, height: 34)
                    .background(ready ? Color.white : Palette.fill, in: Circle())
            }
            .buttonStyle(PressStyle(scale: 0.88))
            .disabled(!ready)
            .accessibilityLabel("Send")
        }
        .animation(Motion.snappy, value: ready)
    }
}
