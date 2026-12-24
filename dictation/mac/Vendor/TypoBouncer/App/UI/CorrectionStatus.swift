import AppKit
import SwiftUI
import QuartzCore

/// Feedback for shortcut-triggered Auto. No text from the selection is displayed.
enum CorrectionStatus: Equatable {
    case correcting, applying, applied, unchanged, review, failed, noText
    var busy: Bool { self == .correcting || self == .applying }
    var needsDetails: Bool { self == .review || self == .failed || self == .noText }
    var title: String {
        switch self {
        case .correcting: String(localized: "Tidying up…")
        case .applying: String(localized: "Applying…")
        case .applied: String(localized: "All tidied up")
        case .unchanged: String(localized: "Looks good already")
        case .review: String(localized: "A quick review")
        case .failed: String(localized: "Couldn't correct")
        case .noText: String(localized: "No text selected")
        }
    }
    var completed: Bool { self == .applied || self == .unchanged }

}
