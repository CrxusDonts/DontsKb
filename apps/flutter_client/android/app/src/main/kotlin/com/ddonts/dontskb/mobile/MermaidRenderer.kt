package com.ddonts.dontskb.mobile

import android.app.Activity
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.util.ArrayDeque

/**
 * Single lazy, headless offscreen WebView host that rasterizes Mermaid diagrams to PNG
 * using the bundled offline `assets/editor/mermaid.js`.
 */
class MermaidRenderer(private val activity: Activity) : MethodChannel.MethodCallHandler {
    private data class Request(
        val id: Int,
        val source: String,
        val theme: String,
        val pixelRatio: Double,
        val result: MethodChannel.Result,
    )

    companion object {
        private const val ENTRY_URL = "${EDITOR_ASSET_ORIGIN}${EDITOR_ASSET_PREFIX}mermaid-render.html"
        private const val MERMAID_JS_PATH = "${EDITOR_ASSET_PREFIX}mermaid.js"
        private const val ENTRY_PATH = "${EDITOR_ASSET_PREFIX}mermaid-render.html"
        private const val BRIDGE_NAME = "dontskbMermaidBridge"
        private const val MAX_SOURCE_CHARS = 50_000
        private const val MAX_PNG_BYTES = 12 * 1024 * 1024
        private const val RENDER_TIMEOUT_MS = 15_000L
        private const val OFFSCREEN_WIDTH = 1280
        private const val OFFSCREEN_HEIGHT = 720
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(activity.applicationContext))
            .build()
    }
    private val queue = ArrayDeque<Request>()
    private var nextId = 0
    private var activeRequest: Request? = null
    private var timeoutRunnable: Runnable? = null
    private var webView: WebView? = null
    private var pageReady = false
    private var disposed = false

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        if (call.method != "render") {
            result.notImplemented()
            return
        }
        if (disposed) {
            result.error("disposed", "Mermaid renderer is disposed.", null)
            return
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            result.error("unsupported", "WebMessageListener unavailable.", null)
            return
        }
        val source = call.argument<String>("source")
        if (source.isNullOrBlank() || source.length > MAX_SOURCE_CHARS) {
            result.error("invalid_source", "Mermaid source is empty or too large.", null)
            return
        }
        val rawTheme = call.argument<String>("theme")
        val theme = if (rawTheme == "dark") "dark" else "light"
        val rawDpr = call.argument<Number>("pixelRatio")?.toDouble() ?: 2.0
        val pixelRatio = if (rawDpr.isFinite()) rawDpr.coerceIn(1.0, 3.0) else 2.0

        mainHandler.post {
            if (disposed) {
                result.error("disposed", "Mermaid renderer is disposed.", null)
                return@post
            }
            queue.addLast(
                Request(
                    id = ++nextId,
                    source = source,
                    theme = theme,
                    pixelRatio = pixelRatio,
                    result = result,
                ),
            )
            drain()
        }
    }

    private fun ensureWebView(): WebView? {
        webView?.let { return it }
        if (disposed || activity.isFinishing || activity.isDestroyed) return null
        val decor = activity.window?.decorView as? ViewGroup ?: return null

        val view = WebView(activity).apply {
            visibility = View.INVISIBLE
            alpha = 0f
            isFocusable = false
            isFocusableInTouchMode = false
            isClickable = false
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        }
        applyLockedWebSettings(view.settings)

        WebViewCompat.addWebMessageListener(
            view,
            BRIDGE_NAME,
            setOf(EDITOR_ASSET_ORIGIN),
        ) { _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
            if (disposed || !isMainFrame || sourceOrigin.toString() != EDITOR_ASSET_ORIGIN) {
                return@addWebMessageListener
            }
            val raw = message.data ?: return@addWebMessageListener
            mainHandler.post { handleBridgeMessage(raw) }
        }

        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val url = request.url
                if (url.scheme == "https" && url.host == "appassets.androidplatform.net") {
                    val path = url.path
                    if ((path == ENTRY_PATH || path == MERMAID_JS_PATH) && isTrustedAssetPath(url, EDITOR_ASSET_PREFIX)) {
                        val cleanUri = Uri.Builder()
                            .scheme("https")
                            .authority("appassets.androidplatform.net")
                            .path(path)
                            .build()
                        return assetLoader.shouldInterceptRequest(cleanUri) ?: forbiddenWebResourceResponse()
                    }
                }
                return forbiddenWebResourceResponse()
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean = !(request.isForMainFrame && request.url?.toString() == ENTRY_URL && view.url == null)

            override fun onPageFinished(view: WebView, url: String?) {
                if (!disposed && url == ENTRY_URL) {
                    pageReady = true
                    drain()
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                mainHandler.post { handleRendererCrash() }
                return true
            }
        }

        decor.addView(
            view,
            FrameLayout.LayoutParams(OFFSCREEN_WIDTH, OFFSCREEN_HEIGHT),
        )
        webView = view
        pageReady = false
        view.loadUrl(ENTRY_URL)
        return view
    }

    private fun drain() {
        if (disposed || activeRequest != null) return
        val next = queue.firstOrNull() ?: return
        val view = ensureWebView()
        if (view == null) {
            queue.removeFirst()
            next.result.error("unavailable", "WebView host is unavailable.", null)
            drain()
            return
        }
        if (!pageReady) return

        queue.removeFirst()
        activeRequest = next
        val runnable = Runnable {
            if (activeRequest?.id == next.id) {
                finishActiveError("timeout", "Mermaid render timed out.")
            }
        }
        timeoutRunnable = runnable
        mainHandler.postDelayed(runnable, RENDER_TIMEOUT_MS)

        val script = buildString {
            append("(function(id,src,theme,dpr){")
            append("Promise.resolve().then(function(){")
            append("if(typeof window.dontskbMermaidRenderPng!=='function'){throw new Error('mermaid unavailable');}")
            append("return window.dontskbMermaidRenderPng(src,theme,dpr);")
            append("}).then(function(r){")
            append("window.$BRIDGE_NAME.postMessage(JSON.stringify({id:id,ok:true,pngBase64:r.pngBase64,width:r.width,height:r.height}));")
            append("}).catch(function(e){")
            append("window.$BRIDGE_NAME.postMessage(JSON.stringify({id:id,ok:false,error:String(e&&e.message||e||'failed')}));")
            append("});")
            append("})(${next.id},${JSONObject.quote(next.source)},${JSONObject.quote(next.theme)},${next.pixelRatio});")
        }
        view.evaluateJavascript(script, null)
    }

    private fun handleBridgeMessage(raw: String) {
        if (disposed) return
        val payload = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return
        }
        val id = payload.optInt("id", -1)
        val current = activeRequest ?: return
        if (id != current.id) return

        if (!payload.optBoolean("ok", false)) {
            finishActiveError("render_failed", payload.optString("error", "Mermaid render failed."))
            return
        }
        val b64 = payload.optString("pngBase64", "")
        val width = payload.optInt("width", 0)
        val height = payload.optInt("height", 0)
        if (b64.isEmpty() || width <= 0 || height <= 0) {
            finishActiveError("invalid_output", "Invalid Mermaid PNG dimensions.")
            return
        }
        val bytes = try {
            Base64.decode(b64, Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            null
        }
        if (bytes == null || bytes.isEmpty() || bytes.size > MAX_PNG_BYTES) {
            finishActiveError("invalid_output", "Invalid or oversized Mermaid PNG payload.")
            return
        }

        clearActiveTimeout()
        activeRequest = null
        current.result.success(
            mapOf(
                "bytes" to bytes,
                "width" to width,
                "height" to height,
            ),
        )
        drain()
    }

    private fun finishActiveError(code: String, message: String) {
        clearActiveTimeout()
        val current = activeRequest ?: return
        activeRequest = null
        current.result.error(code, message, null)
        drain()
    }

    private fun clearActiveTimeout() {
        timeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        timeoutRunnable = null
    }

    private fun handleRendererCrash() {
        destroyWebView()
        finishActiveError("render_process_gone", "Mermaid WebView process terminated.")
    }

    private fun destroyWebView() {
        pageReady = false
        val view = webView ?: return
        webView = null
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(view, BRIDGE_NAME)
        }
        (view.parent as? ViewGroup)?.removeView(view)
        view.stopLoading()
        view.destroy()
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        clearActiveTimeout()
        activeRequest?.result?.error("disposed", "Mermaid renderer is disposed.", null)
        activeRequest = null
        while (queue.isNotEmpty()) {
            queue.removeFirst().result.error("disposed", "Mermaid renderer is disposed.", null)
        }
        destroyWebView()
    }
}
