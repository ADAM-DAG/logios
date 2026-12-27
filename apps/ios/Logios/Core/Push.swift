import Combine
import UIKit
import WidgetKit
import UserNotifications

/// Owns the store so a notification tap on a cold launch has somewhere to go,
/// hands the device token to the board, and routes taps.
@MainActor
final class AppDelegate: NSObject, ObservableObject, UIApplicationDelegate, @preconcurrency UNUserNotificationCenterDelegate {
    @Published private(set) var store = AppStore()

    func connected() {
        store.disconnect()
        store = AppStore()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// The delegate goes in before launch finishes, so the tap that launched the app is delivered.
    func application(_ application: UIApplication, willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        Push.registerIfAllowed()
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        let api = store.api
        Task { try? await api.registerPush(token: token, env: Push.environment) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {}

    /// In the app, still show it: he may be on another tab. A widget Hermes
    /// finished is a banner with sound here too, and its run ends on Home.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        let content = notification.request.content
        if content.threadIdentifier == "widgets" {
            if let id = content.userInfo["id"] as? String {
                store.widgets.runEnded(id, text: content.body, failed: content.title == "Widget not made")
            }
            return [.banner, .sound, .list]
        }
        return [.banner, .list, .sound]
    }

    /// The completion-handler form, on the main thread: the async form calls its
    /// completion off the main thread, and UIKit aborts when the tap brings the
    /// app back from the background.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let content = response.notification.request.content
        store.openPush(PushRoute(userInfo: content.userInfo), title: content.title, subtitle: content.subtitle)
        completionHandler()
    }
}

/// Notifications from the board: new mail from people, the briefing, broken automations.
@MainActor
enum Push {
    private static let askedKey = "pushAsked"

    /// Every launch, once allowed: tokens can change, and the board may have dropped one.
    static func registerIfAllowed() {
        guard Pairing.token != nil else { return }
        Task {
            let settings = await UNUserNotificationCenter.current().notificationSettings()
            if [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus) {
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    /// The system prompt, once, the first time he goes to his mail. Not on first launch.
    static func askOnce() {
        guard !UserDefaults.standard.bool(forKey: askedKey) else { return }
        UserDefaults.standard.set(true, forKey: askedKey)
        Task {
            let granted = (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            if granted { UIApplication.shared.registerForRemoteNotifications() }
        }
    }

    /// Whether the board's alerts reach him, so the app needn't say the same in a toast.
    static func alertsAllowed() async -> Bool {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        return [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus) && settings.alertSetting == .enabled
    }

    /// A mail closed here takes its notification off the lock screen too.
    static func clear(mails ids: [String]) {
        let wanted = Set(ids)
        let center = UNUserNotificationCenter.current()
        Task {
            let delivered = await center.deliveredNotifications()
            let gone = delivered.filter { n in (n.request.content.userInfo["id"] as? String).map(wanted.contains) ?? false }
            if !gone.isEmpty { center.removeDeliveredNotifications(withIdentifiers: gone.map(\.request.identifier)) }
        }
    }

    /// Which APNs the token belongs to (sandbox or production).
    static var environment: String { Shared.apnsEnvironment }
}

extension AppStore {
    /// A notification, the Live Activity or a widget was tapped. Every route lands
    /// somewhere: mail opens that conversation (or the list), Hermes the chat the
    /// reply or message is in, everything else (a widget Hermes made, the
    /// briefing, an automation error) Home. Whatever sheet was up goes
    /// first, or the new screen would open underneath it.
    /// `title`/`subtitle` are the notification's (sender and subject for mail),
    /// for a mail the snapshot doesn't have yet.
    func openPush(_ route: PushRoute, title: String? = nil, subtitle: String? = nil) {
        Presentation.dismissAll()
        switch route {
        case .home: open(.home)
        case .code: open(.code)
        case .machines: open(.machines)
        case .hermes(let id): openReply(id)
        case .draft(let id): openDraft(id)
        case .mail(let id):
            mailTab = .needs
            inboxFilter = nil
            open(.mail)
            guard let id else { return }
            mailPath = [.mail(id)]
            if mail(id) == nil { awaitMail(id, from: title, subject: subtitle) }
        }
    }
}
