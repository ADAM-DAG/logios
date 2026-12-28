import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let clipboard = FlutterMethodChannel(
      name: "app.logios/clipboard", binaryMessenger: engineBridge.applicationRegistrar.messenger())
    clipboard.setMethodCallHandler { call, result in
      guard call.method == "copy", let text = call.arguments as? String else {
        result(FlutterMethodNotImplemented)
        return
      }
      UIPasteboard.general.setItems([["public.utf8-plain-text": text]], options: [.localOnly: true])
      result(nil)
    }
  }
}
