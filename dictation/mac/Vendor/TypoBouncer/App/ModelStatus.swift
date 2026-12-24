import Foundation
import FoundationModels

enum ModelStatus: Equatable {
    case ready
    case deviceNotEligible
    case intelligenceDisabled
    case modelNotReady
    /// macOS withholds its model while Siri and the Mac use different languages,
    /// but reports only that the model is not ready.
    case languageMismatch(siri: String, mac: String)
    case unknown

    /// Regional variants Siri offers separately. Other regions, such as en-NL, use one
    /// of these, so a different region is not evidence of a mismatch for them.
    private static let siriEnglishRegions: Set<String> = ["AU", "CA", "GB", "IE", "IN", "NZ", "SG", "US", "ZA"]

    init(availability: SystemLanguageModel.Availability, siriLanguage: String?, macLanguage: String?) {
        self.init(availability: availability)
        if self == .modelNotReady, let siriLanguage, let macLanguage,
           Self.languagesDiffer(siri: siriLanguage, mac: macLanguage) {
            self = .languageMismatch(siri: siriLanguage, mac: macLanguage)
        }
    }

    /// Reads two language settings, only to explain why the model is missing.
    static func current(_ model: SystemLanguageModel) -> ModelStatus {
        let availability = model.availability
        guard availability != .available else { return .ready }
        let siri = CFPreferencesCopyAppValue("Session Language" as CFString, "com.apple.assistant.backedup" as CFString) as? String
        // The global value: a per-app language choice does not affect Apple Intelligence.
        let mac = CFPreferencesCopyValue("AppleLanguages" as CFString, kCFPreferencesAnyApplication,
            kCFPreferencesCurrentUser, kCFPreferencesAnyHost) as? [String]
        return ModelStatus(availability: availability, siriLanguage: siri, macLanguage: mac?.first)
    }

    static func languagesDiffer(siri: String, mac: String) -> Bool {
        let siri = Locale.Language(identifier: siri), mac = Locale.Language(identifier: mac)
        guard let siriCode = siri.languageCode?.identifier, let macCode = mac.languageCode?.identifier else { return false }
        if siriCode != macCode { return true }
        guard siriCode == "en", let siriRegion = siri.region?.identifier, let macRegion = mac.region?.identifier,
              siriEnglishRegions.contains(siriRegion), siriEnglishRegions.contains(macRegion) else { return false }
        return siriRegion != macRegion
    }

    /// The System Settings page where the user can resolve this, if there is one.
    var settingsURL: URL? {
        switch self {
        case .languageMismatch, .intelligenceDisabled, .modelNotReady:
            URL(string: "x-apple.systempreferences:com.apple.Siri-Settings.extension")
        case .ready, .deviceNotEligible, .unknown: nil
        }
    }

    init(availability: SystemLanguageModel.Availability) {
        switch availability {
        case .available: self = .ready
        case .unavailable(.deviceNotEligible): self = .deviceNotEligible
        case .unavailable(.appleIntelligenceNotEnabled): self = .intelligenceDisabled
        case .unavailable(.modelNotReady): self = .modelNotReady
        case .unavailable: self = .unknown
        }
    }

    var title: String {
        switch self {
        case .ready: String(localized: "Model ready")
        case .deviceNotEligible: String(localized: "This Mac is not supported")
        case .intelligenceDisabled: String(localized: "Apple Intelligence is off")
        case .modelNotReady: String(localized: "Model is getting ready")
        case .languageMismatch: String(localized: "Siri language needs a change")
        case .unknown: String(localized: "Model unavailable")
        }
    }

    var detail: String {
        switch self {
        case .ready: String(localized: "Apple’s on-device model is available on this Mac.")
        case .deviceNotEligible: String(localized: "Typo Bouncer needs a Mac that supports Apple Intelligence.")
        case .intelligenceDisabled: String(localized: "Enable Apple Intelligence in System Settings to use proofreading.")
        case .modelNotReady: String(localized: "Apple’s model is still downloading or preparing. Check again shortly.")
        case .languageMismatch(let siri, let mac):
            String(localized: "Apple Intelligence is off because Siri uses \(Self.name(siri)) and your Mac uses \(Self.name(mac)). Set Siri to your Mac’s language. macOS then downloads the model.")
        case .unknown: String(localized: "Apple’s on-device model is currently unavailable.")
        }
    }

    private static func name(_ identifier: String) -> String {
        Locale.current.localizedString(forIdentifier: identifier) ?? identifier
    }
}
