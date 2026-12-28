import SwiftUI
import UniformTypeIdentifiers

extension AskStore {
  var selectedRoute: String {
    if !photos.isEmpty { return photoModel?.id ?? "off" }
    return model.or(choices["routes"]["chat"].text)
  }

  var selectedModel: Payload? {
    let route = selectedRoute
    return choices["models"].list.first { $0.id == route }
  }

  var modelTitle: String {
    if let current = selectedModel {
      let label = current["label"].text
      if current.id == "hermes" {
        return label.components(separatedBy: " · ").last?
          .replacingOccurrences(of: " (default)", with: "").or("Hermes") ?? "Hermes"
      }
      return current["name"].text.or(label.components(separatedBy: " · ").last ?? label)
    }
    if !photos.isEmpty { return "Choose photo model" }
    if selectedRoute == "off" { return "Set up chat" }
    return model.isEmpty ? "Default" : "Model unavailable"
  }

  var canSubmit: Bool {
    photos.isEmpty ? !draft.boardTrim.isEmpty : photoModel != nil
  }
}

struct AskComposer: View {
  @Bindable var store: AskStore
  let board: NativeBoard
  @FocusState private var typing: Bool
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorSchemeContrast) private var contrast
  @State private var hovering = false
  private var voice: DashboardVoice { board.voice }
  private var recording: Bool { voice.destination == .ask }
  private var motion: Animation? { reduceMotion ? nil : .snappy(duration: 0.21, extraBounce: 0) }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 19, style: .continuous)
    VStack(alignment: .leading, spacing: 10) {
      if !store.photos.isEmpty {
        AskThumbnails(photos: store.photos) { photo in
          store.photos.removeAll { $0.id == photo.id }
          typing = true
        }.padding(.horizontal, 6)
      }
      TextField("Ask Logios", text: $store.draft, axis: .vertical)
        .font(.system(size: 14))
        .textFieldStyle(.plain)
        .lineLimit(1...7)
        .fixedSize(horizontal: false, vertical: true)
        .focused($typing)
        .frame(maxWidth: .infinity, minHeight: 34, alignment: .topLeading)
        .padding(.horizontal, 6)
        .contentShape(Rectangle())
        .onTapGesture { typing = true }
        .onKeyPress(keys: [.return], phases: .down) { key in
          let editor = board.view.window?.firstResponder as? NSTextView
          if editor?.hasMarkedText() == true { return .ignored }
          if key.modifiers.contains(.shift) || key.modifiers.contains(.option) {
            guard let editor else { return .ignored }
            // Let the field editor keep the insertion point, selection and undo history.
            editor.insertText("\n", replacementRange: editor.selectedRange())
          } else if !recording && store.canSubmit {
            submit()
          }
          return .handled
        }
      HStack(spacing: 4) {
        if recording {
          recordingControls
        } else {
          Button("Attach photos", systemImage: "plus") {
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.image]
            panel.allowsMultipleSelection = true
            if panel.runModal() == .OK { store.add(panel.urls) }
            typing = true
          }
          .font(.system(size: 16, weight: .medium))
          .buttonStyle(ToolButtonStyle())
          .disabled(store.photos.count >= 4).help("Attach photos")
          modelMenu
          Spacer(minLength: 0)
          if board.overview["services"].list.contains(where: {
            $0.id == "speech" && $0["status"] == "up"
          }) {
            Button("Dictate", systemImage: "mic") { voice.record(into: .ask, on: board) }
              .buttonStyle(ToolButtonStyle()).disabled(voice.destination != nil)
              .help("Dictate")
          }
          if !store.busy || store.canSubmit {
            Button(store.busy ? "Queue message" : "Send message", systemImage: "arrow.up") {
              submit()
            }
            .buttonStyle(SubmitStyle()).disabled(!store.canSubmit)
            .help(store.busy ? "Queue message  ↩" : "Send  ↩")
            .transition(.scale(scale: 0.85).combined(with: .opacity))
          }
        }
        if store.busy {
          Button("Stop response", systemImage: "stop.fill") { store.stop() }
            .buttonStyle(SubmitStyle(stop: true)).help("Stop response")
        }
      }
      .labelStyle(.iconOnly)
      .font(.system(size: 15, weight: .medium))
    }
    .padding(.horizontal, 10).padding(.top, 14).padding(.bottom, 10)
    .background(shape.fill(Color(white: 0.118)).onTapGesture { typing = true })
    .overlay {
      shape.strokeBorder(
        .white.opacity(contrast == .increased ? 0.42 : typing ? 0.19 : hovering ? 0.14 : 0.10)
      )
      .allowsHitTesting(false)
    }
    .onHover { hovering = $0 }
    .animation(motion, value: typing)
    .animation(motion, value: hovering)
    .animation(motion, value: store.photos.count)
    .animation(motion, value: recording)
    .animation(motion, value: store.busy)
    .animation(motion, value: store.busy && store.canSubmit)
    .onAppear { typing = true }
    .onChange(of: store.focus) { typing = true }
    .onChange(of: recording) { if !recording { typing = true } }
    .onDisappear { if recording { voice.cancel() } }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Message composer")
    .padding(.horizontal, 12).padding(.bottom, 12).padding(.top, 6)
  }

  private func submit() {
    store.send()
    typing = true
  }

  private var modelMenu: some View {
    Menu {
      if store.photos.isEmpty {
        Picker("Chat model", selection: $store.model) {
          Text("Default").tag("")
          ForEach(store.choices["models"].list, id: \.id) { model in
            Text(model["label"].text).tag(model.id)
          }
        }.pickerStyle(.inline)
        Divider()
      } else if let model = store.photoModel {
        Label(model["label"].text, systemImage: "photo").disabled(true)
        Divider()
      }
      if store.selectedRoute.hasPrefix("chatgpt:") {
        Button("Manage ChatGPT usage…", systemImage: "arrow.up.right") {
          board.open("https://chatgpt.com/settings/usage")
        }
      }
      Button("AI defaults…", systemImage: "slider.horizontal.3") { board.settings(.models) }
    } label: {
      HStack(spacing: 5) {
        if !store.photos.isEmpty { Image(systemName: "photo").font(.caption) }
        Text(store.modelTitle).lineLimit(1).truncationMode(.middle)
        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(
          .secondary)
      }.font(.system(size: 12.5, weight: .medium))
    }.menuStyle(.button).menuIndicator(.hidden).buttonStyle(ToolButtonStyle(inset: 7))
      .accessibilityLabel(store.photos.isEmpty ? "Chat model" : "Photo model")
      .accessibilityValue(store.modelTitle)
      .help(store.selectedModel?["label"].text ?? "AI defaults")
  }

  @ViewBuilder private var recordingControls: some View {
    Button("Cancel dictation", systemImage: "xmark") { voice.cancel() }
      .buttonStyle(ToolButtonStyle()).help("Cancel dictation")
    if let recorder = voice.recorder {
      TimelineView(.periodic(from: .now, by: 1)) { _ in
        HStack(spacing: 6) {
          Circle().fill(.red).frame(width: 7, height: 7)
          Text(
            Duration.seconds(recorder.elapsed).formatted(
              .time(pattern: .minuteSecond(padMinuteToLength: 1)))
          )
          .font(.callout.monospacedDigit())
        }
      }
      Spacer(minLength: 0)
      Button("Transcribe", systemImage: "checkmark") {
        voice.transcribe(.recording(recorder.stop()), into: .ask, on: board)
      }.buttonStyle(SubmitStyle()).help("Transcribe recording")
    } else {
      ProgressView().controlSize(.small)
      Text(voice.requesting ? "Waiting for microphone…" : "Transcribing…").lineLimit(1).font(
        .callout)
      Spacer(minLength: 0)
    }
  }
}

private struct SubmitStyle: ButtonStyle {
  var stop = false
  @Environment(\.isEnabled) private var enabled
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var hovering = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: stop ? 11 : 16, weight: .semibold))
      .foregroundStyle(Color(white: 0.11))
      .frame(width: 30, height: 30)
      .background(.white.opacity(enabled ? (hovering ? 0.86 : 0.98) : 0.42), in: Circle())
      .contentShape(Circle())
      .onHover { hovering = $0 }
      .scaleEffect(configuration.isPressed && !reduceMotion ? 0.92 : 1)
      .animation(reduceMotion ? nil : .easeOut(duration: 0.13), value: enabled)
      .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: hovering)
      .animation(reduceMotion ? nil : .snappy(duration: 0.16), value: configuration.isPressed)
  }
}

struct AskThumbnails: View {
  let photos: [AskPhoto]
  var remove: ((AskPhoto) -> Void)?
  var body: some View {
    HStack(spacing: 10) {
      ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
        Image(decorative: photo.preview, scale: 2)
          .resizable().scaledToFill().frame(width: 50, height: 50)
          .clipShape(RoundedRectangle(cornerRadius: 9))
          .overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(.white.opacity(0.13)) }
          .accessibilityLabel("Image \(index + 1)")
          .overlay(alignment: .topTrailing) {
            if let remove {
              Button("Remove image \(index + 1)", systemImage: "xmark.circle.fill") {
                remove(photo)
              }
              .labelStyle(.iconOnly).buttonStyle(.plain).symbolRenderingMode(.palette)
              .foregroundStyle(.white, .black).offset(x: 4, y: -4)
            }
          }
      }
    }
  }
}
