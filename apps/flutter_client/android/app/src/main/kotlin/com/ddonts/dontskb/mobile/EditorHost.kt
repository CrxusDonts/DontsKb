package com.ddonts.dontskb.mobile

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.ConcurrentHashMap

internal const val EDITOR_ASSET_ORIGIN = "https://appassets.androidplatform.net"
internal const val EDITOR_ASSET_PREFIX = "/assets/flutter_assets/assets/editor/"
internal const val EDITOR_ENTRY_URL = "${EDITOR_ASSET_ORIGIN}${EDITOR_ASSET_PREFIX}index.html"

internal fun forbiddenWebResourceResponse(): WebResourceResponse =
    WebResourceResponse(
        "text/plain",
        "utf-8",
        403,
        "Forbidden",
        emptyMap(),
        ByteArrayInputStream(ByteArray(0)),
    )

internal fun isTrustedAssetPath(url: Uri?, allowedPathPrefix: String): Boolean {
    if (url == null || url.scheme != "https" || url.host != "appassets.androidplatform.net") {
        return false
    }
    if (url.userInfo != null || url.port != -1) return false
    val path = url.path ?: return false
    if (!path.startsWith(allowedPathPrefix)) return false
    val segments = path.split('/')
    return segments.none { it == ".." || it == "." || it.contains('\\') }
}

internal fun applyLockedWebSettings(settings: WebSettings) {
    settings.javaScriptEnabled = true
    settings.domStorageEnabled = false
    settings.databaseEnabled = false
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    settings.javaScriptCanOpenWindowsAutomatically = false
    settings.setSupportMultipleWindows(false)
    settings.setSupportZoom(false)
    settings.builtInZoomControls = false
    settings.displayZoomControls = false
    settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
}

class EditorHost(
    private val context: Context,
    messenger: BinaryMessenger,
) : PlatformViewFactory(StandardMessageCodec.INSTANCE), EditorPlatformApi {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val flutterApi = EditorFlutterApi(messenger)
    private val views = ConcurrentHashMap<Long, EditorPlatformView>()

    init {
        EditorPlatformApi.setUp(messenger, this)
    }

    override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
        val params = args as? Map<*, *>
        val themeArg = params?.get("theme") as? String
        val uiNight = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        val isDark = when (themeArg) {
            "dark" -> true
            "light" -> false
            else -> uiNight
        }
        val view = EditorPlatformView(
            context = context,
            viewId = viewId.toLong(),
            initialDark = isDark,
            onReceive = { id, json ->
                mainHandler.post {
                    flutterApi.receive(id, json) { }
                }
            },
            onDispose = { id -> views.remove(id) },
        )
        views[viewId.toLong()] = view
        return view
    }

    override fun send(viewId: Long, json: String) {
        val view = views[viewId] ?: throw FlutterError("editor_unavailable", null, null)
        if (json.contains("\"appearance\"")) {
            val payload = try {
                JSONObject(json)
            } catch (_: Exception) {
                null
            }
            if (payload?.optString("type") == "appearance") {
                val theme = payload.optString("theme")
                view.updateTheme(theme == "dark")
            }
        }
        mainHandler.post {
            view.sendJson(json)
        }
    }

    override fun focusEditor(
        viewId: Long,
        session: String,
        target: EditorFocusTarget,
        callback: (Result<Boolean>) -> Unit,
    ) {
        mainHandler.post {
            val view = views[viewId]
            if (view == null) {
                callback(Result.success(false))
                return@post
            }
            val cmd = when (target) {
                EditorFocusTarget.TITLE -> "focusTitle"
                EditorFocusTarget.BODY -> "focusBody"
                EditorFocusTarget.FIND_REPLACE -> "openFindReplace"
            }
            view.focusCommand(session, cmd, callback)
        }
    }

    override fun setTitle(
        viewId: Long,
        session: String,
        title: String,
        callback: (Result<Boolean>) -> Unit,
    ) {
        mainHandler.post {
            val view = views[viewId]
            if (view == null) {
                callback(Result.success(false))
                return@post
            }
            view.setTitleCommand(session, title, callback)
        }
    }
}

private class EditorPlatformView(
    context: Context,
    private val viewId: Long,
    initialDark: Boolean,
    private val onReceive: (Long, String) -> Unit,
    private val onDispose: (Long) -> Unit,
) : PlatformView {
    private val viewHandler = Handler(Looper.getMainLooper())
    private val container = FrameLayout(context)
    private val webView = WebView(context)
    private val assetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
    // Written by the trusted editor UI thread; resource interception runs on WebView workers.
    private val inlineOrigins = ConcurrentHashMap<String, Set<String>>()
    private val bridgeSupported =
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    private var revealed = false
    private var disposed = false

    companion object {
        private const val BRIDGE_NAME = "dontskbEditorBridge"
        private const val MAX_MESSAGE_BYTES = 9 * 1024 * 1024
        private const val RENDERER_CRASHED_JSON =
            """{"version":1,"type":"error","reason":"renderer_crashed"}"""
        private const val WEBVIEW_UNSUPPORTED_JSON =
            """{"version":1,"type":"error","reason":"webview_unsupported"}"""

        fun paperColor(dark: Boolean): Int =
            if (dark) Color.rgb(0x20, 0x25, 0x2D) else Color.rgb(0xFB, 0xFB, 0xFA)
    }

    init {
        val bg = paperColor(initialDark)
        container.setBackgroundColor(bg)
        webView.setBackgroundColor(bg)
        webView.alpha = 0f
        webView.isFocusable = true
        webView.isFocusableInTouchMode = true
        applyLockedWebSettings(webView.settings)

        container.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )

        if (!bridgeSupported) {
            notifyError(WEBVIEW_UNSUPPORTED_JSON)
        } else {
            val initScript = buildString {
                append("window.webkit={messageHandlers:{editor:{postMessage:function(m){")
                append("window.$BRIDGE_NAME.postMessage(typeof m==='string'?m:JSON.stringify(m));")
                append("}}}};")
                append("document.documentElement.dataset.theme='${if (initialDark) "dark" else "light"}';")
            }
            WebViewCompat.addDocumentStartJavaScript(webView, initScript, setOf(EDITOR_ASSET_ORIGIN))
            WebViewCompat.addWebMessageListener(
                webView,
                BRIDGE_NAME,
                setOf(EDITOR_ASSET_ORIGIN),
            ) { _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
                if (disposed || !isMainFrame || sourceOrigin.toString() != EDITOR_ASSET_ORIGIN) {
                    return@addWebMessageListener
                }
                val json = message.data ?: return@addWebMessageListener
                if (json.toByteArray(Charsets.UTF_8).size > MAX_MESSAGE_BYTES) {
                    return@addWebMessageListener
                }
                val payload = try {
                    JSONObject(json)
                } catch (_: Exception) {
                    return@addWebMessageListener
                }
                val type = payload.optString("type")
                if (type == "inlineHtmlOrigins") {
                    val id = payload.optString("instanceId")
                    val raw = payload.optJSONArray("origins") ?: return@addWebMessageListener
                    if (!id.matches(Regex("[a-f0-9]{32}"))) return@addWebMessageListener
                    val origins = (0 until raw.length()).map { raw.optString(it) }.toSet()
                    if (origins.isEmpty()) inlineOrigins.remove(id) else inlineOrigins[id] = origins
                    return@addWebMessageListener
                }
                onReceive(viewId, json)
                if (type == "opened" || type == "error") {
                    reveal()
                }
            }

            webView.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val url = request.url
                    if (!request.isForMainFrame && url.scheme == "https" && url.userInfo == null &&
                        request.method == "GET" && inlineOrigins.values.any { "https://${url.encodedAuthority}" in it }
                    ) {
                        return null
                    }
                    if (!isTrustedAssetPath(request.url, EDITOR_ASSET_PREFIX)) {
                        return forbiddenWebResourceResponse()
                    }
                    val cleanUri = Uri.Builder()
                        .scheme("https")
                        .authority("appassets.androidplatform.net")
                        .path(request.url.path)
                        .build()
                    return assetLoader.shouldInterceptRequest(cleanUri) ?: forbiddenWebResourceResponse()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val target = request.url?.toString()
                    if (request.isForMainFrame) return !(target == EDITOR_ENTRY_URL && view.url == null)
                    val host = "${EDITOR_ASSET_ORIGIN}${EDITOR_ASSET_PREFIX}html-runtime-host.html"
                    return target?.substringBefore('#') != host && target != "about:srcdoc" && target != "about:blank"
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (!disposed && url == EDITOR_ENTRY_URL) {
                        viewHandler.postDelayed({ reveal() }, 1500)
                    }
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail,
                ): Boolean {
                    notifyError(RENDERER_CRASHED_JSON)
                    return true
                }
            }

            webView.loadUrl(EDITOR_ENTRY_URL)
        }
    }

    private fun notifyError(errorJson: String) {
        viewHandler.post {
            if (disposed) return@post
            onReceive(viewId, errorJson)
            reveal()
        }
    }

    private fun isTrustedPage(): Boolean = !disposed && bridgeSupported && webView.url == EDITOR_ENTRY_URL

    fun updateTheme(dark: Boolean) {
        viewHandler.post {
            if (disposed) return@post
            val bg = paperColor(dark)
            container.setBackgroundColor(bg)
            webView.setBackgroundColor(bg)
        }
    }

    private fun reveal() {
        viewHandler.post {
            if (disposed || revealed) return@post
            revealed = true
            webView.alpha = 1f
        }
    }

    fun sendJson(json: String) {
        if (disposed) return
        if (!bridgeSupported) {
            notifyError(WEBVIEW_UNSUPPORTED_JSON)
            return
        }
        if (!isTrustedPage()) return
        webView.evaluateJavascript(
            "window.dontskbReceive?.(JSON.parse(${JSONObject.quote(json)}));",
            null,
        )
    }

    fun focusCommand(session: String, command: String, callback: (Result<Boolean>) -> Unit) {
        if (!isTrustedPage()) {
            callback(Result.success(false))
            return
        }
        webView.requestFocus()
        val script = "Boolean(window.dontskbReceive?.({version:1,type:${JSONObject.quote(command)},session:${JSONObject.quote(session)}})===true);"
        webView.evaluateJavascript(script) { raw ->
            val accepted = raw == "true"
            if (accepted && !disposed) {
                val imm = webView.context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT)
            }
            callback(Result.success(accepted && !disposed && webView.hasFocus()))
        }
    }

    fun setTitleCommand(session: String, title: String, callback: (Result<Boolean>) -> Unit) {
        if (!isTrustedPage()) {
            callback(Result.success(false))
            return
        }
        val script = "Boolean(window.dontskbReceive?.({version:1,type:'setTitle',session:${JSONObject.quote(session)},title:${JSONObject.quote(title)}})===true);"
        webView.evaluateJavascript(script) { raw ->
            callback(Result.success(!disposed && raw == "true"))
        }
    }

    override fun getView(): View = container

    override fun dispose() {
        if (disposed) return
        disposed = true
        onDispose(viewId)
        inlineOrigins.clear()
        viewHandler.removeCallbacksAndMessages(null)
        if (bridgeSupported && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(webView, BRIDGE_NAME)
        }
        container.removeAllViews()
        webView.stopLoading()
        webView.destroy()
    }
}
