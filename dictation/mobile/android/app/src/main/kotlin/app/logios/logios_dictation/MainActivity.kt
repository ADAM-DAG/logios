package app.logios.logios_dictation

import android.content.ClipData
import android.content.ClipboardManager
import android.os.PersistableBundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "app.logios/clipboard")
            .setMethodCallHandler { call, result ->
                val text = call.arguments as? String
                if (call.method != "copy" || text == null) {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                val clip = ClipData.newPlainText("Dictation", text)
                clip.description.extras = PersistableBundle().apply {
                    putBoolean("android.content.extra.IS_SENSITIVE", true)
                }
                try {
                    getSystemService(ClipboardManager::class.java)!!.setPrimaryClip(clip)
                    result.success(null)
                } catch (_: SecurityException) {
                    result.error("unavailable", "Clipboard unavailable", null)
                }
            }
    }
}
