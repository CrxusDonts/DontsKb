package com.ddonts.dontskb.mobile

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject

@TauriPlugin
class MobilePlugin(private val activity: Activity) : Plugin(activity) {
    private val credentials = CredentialStore(activity)
    private val shares = ShareQueue(activity)
    private var web: WebView? = null
    private var pendingSave: ByteArray? = null
    private var ready = false

    override fun load(webView: WebView) {
        web = webView
        try { shares.receive(activity.intent) } catch (_: Exception) {
            android.widget.Toast.makeText(activity, "无法接收分享，请检查文件大小后重试。", android.widget.Toast.LENGTH_LONG).show()
        }
        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val density = activity.resources.displayMetrics.density
            if (ready) webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('dontskb:mobile-insets',{detail:{top:${bars.top / density},bottom:${bars.bottom / density},keyboard:${insets.isVisible(WindowInsetsCompat.Type.ime())}}}))", null)
            insets
        }
        (activity as AppCompatActivity).onBackPressedDispatcher.addCallback(activity, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                event("dontskb:mobile-back")
            }
        })
    }

    private fun event(name: String) {
        web?.post { web?.evaluateJavascript("window.dispatchEvent(new Event('$name'))", null) }
    }

    override fun onNewIntent(intent: Intent) {
        try { shares.receive(intent) } catch (_: Exception) {
            android.widget.Toast.makeText(activity, "无法接收分享，请检查文件大小后重试。", android.widget.Toast.LENGTH_LONG).show()
        }
        if (ready) event("dontskb:mobile-shares")
    }

    override fun onPause() { if (ready) event("dontskb:mobile-pause") }
    override fun onResume() { if (ready) event("dontskb:mobile-shares") }

    private fun execute(invoke: Invoke, run: () -> JSObject) {
        try { invoke.resolve(run()) } catch (_: Exception) { invoke.reject("Android 操作未完成，请重试。") }
    }

    @Command fun readRefresh(invoke: Invoke) = execute(invoke) {
        JSObject().put("value", credentials.read(invoke.getArgs().getString("origin")) ?: JSONObject.NULL) as JSObject
    }

    @Command fun writeRefresh(invoke: Invoke) = execute(invoke) {
        val args = invoke.getArgs()
        credentials.write(args.getString("origin"), if (args.isNull("value")) null else args.getString("value"))
        JSObject()
    }

    @Command fun ready(invoke: Invoke) {
        ready = true
        web?.let { ViewCompat.requestApplyInsets(it) }
        event("dontskb:mobile-shares")
        invoke.resolve(JSObject())
    }

    @Command fun background(invoke: Invoke) {
        activity.moveTaskToBack(true)
        invoke.resolve(JSObject())
    }

    @Command fun openExternal(invoke: Invoke) = execute(invoke) {
        val uri = Uri.parse(invoke.getArgs().getString("url"))
        require(uri.scheme == "https" || uri.scheme == "http")
        require(uri.userInfo == null)
        activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        JSObject()
    }

    @Command fun saveFile(invoke: Invoke) {
        if (pendingSave != null) {
            invoke.reject("已有文件正在保存。")
            return
        }
        try {
            val args = invoke.getArgs()
            pendingSave = Base64.decode(args.getString("base64"), Base64.NO_WRAP)
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(args.getString("mimeType")).putExtra(Intent.EXTRA_TITLE, args.getString("name"))
            startActivityForResult(invoke, intent, "fileSaved")
        } catch (_: Exception) {
            pendingSave = null
            invoke.reject("无法打开文件保存界面。")
        }
    }

    @ActivityCallback fun fileSaved(invoke: Invoke, result: ActivityResult) {
        val bytes = pendingSave
        pendingSave = null
        execute(invoke) {
            val uri = result.data?.data
            val saved = result.resultCode == Activity.RESULT_OK && uri != null
            if (saved) {
                check(bytes != null)
                val output = activity.contentResolver.openOutputStream(uri!!) ?: error("Cannot open output")
                output.use { it.write(bytes) }
            }
            JSObject().put("saved", saved) as JSObject
        }
    }

    @Command fun listShares(invoke: Invoke) = execute(invoke) {
        val args = invoke.getArgs()
        JSObject().put("shares", shares.list(args.getString("origin"), args.getString("owner"))) as JSObject
    }

    @Command fun readShareFile(invoke: Invoke) = execute(invoke) {
        val args = invoke.getArgs()
        shares.readFile(args.getString("id"), args.getString("fileId"), args.getString("owner"), args.getString("origin"))
    }

    @Command fun updateShare(invoke: Invoke) = execute(invoke) {
        shares.bind(invoke.getArgs())
        JSObject()
    }

    @Command fun completeShare(invoke: Invoke) = execute(invoke) {
        shares.complete(invoke.getArgs())
        JSObject()
    }
}
