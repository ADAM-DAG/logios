/// A proxy failure can leave the original run alive. Reattach by run ID
/// without replaying the prompt or a one-time approval.
enum ChatStreamStatus {
    static func canResume(_ status: Int) -> Bool {
        switch status {
        case 408, 425, 429, 500, 502, 503, 504: true
        default: false
        }
    }
}

/// Keep the photo bytes and their selected destination together in memory.
/// Archives have only thumbnails, which must never turn into a text request.
struct ChatDelivery {
    let model: String?
    let images: [String]

    init(textModel: String?) {
        model = textModel == "" ? nil : textModel
        images = []
    }

    init?(photoModel: String?, available: [String], images: [String]) {
        guard let id = photoModel, !id.isEmpty, id != "off", available.contains(id),
              (1...4).contains(images.count), images.allSatisfy({ !$0.isEmpty }) else { return nil }
        model = id
        self.images = images
    }

    static func queued(textModel: String?, thumbnails: [String]?, photos: ChatDelivery?) -> ChatDelivery? {
        guard let thumbnails else { return photos == nil ? ChatDelivery(textModel: textModel) : nil }
        guard let photos, !photos.images.isEmpty, photos.images.count == thumbnails.count else { return nil }
        return photos
    }
}
