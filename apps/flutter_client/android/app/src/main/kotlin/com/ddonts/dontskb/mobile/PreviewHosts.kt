package com.ddonts.dontskb.mobile

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.UUID
import kotlin.math.abs
import kotlin.math.ceil

private class SimpleView(private val view: View) : PlatformView {
    override fun getView(): View = view
    override fun dispose() {}
}

/** Separate sandboxed WebView hosting bundled drawio.html wrapper. */
class DrawioHost(messenger: BinaryMessenger) : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    private val events = MethodChannel(messenger, "dontskb/drawio-events")
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
        val source = (args as? Map<*, *>)?.get("source") as? String
        if ((source?.toByteArray(Charsets.UTF_8)?.size ?: 0) > 2 * 1024 * 1024) {
            return SimpleView(TextView(context).apply { text = "图表编辑器无法打开。" })
        }
        return DrawioPlatformView(context, viewId, source, mainHandler, events)
    }
}

private class DrawioPlatformView(
    context: Context,
    private val viewId: Int,
    private val source: String?,
    private val mainHandler: Handler,
    private val events: MethodChannel,
) : PlatformView {
    private val webView = WebView(context)
    private val assetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
    private var disposed = false

    companion object {
        private const val ENTRY_URL = "${EDITOR_ASSET_ORIGIN}${EDITOR_ASSET_PREFIX}drawio.html"
        private const val BRIDGE_NAME = "dontskbDrawioBridge"
        private const val MAX_EVENT_BYTES = 14 * 1024 * 1024
    }

    init {
        applyLockedWebSettings(webView.settings)
        val bridgeSupported = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        if (!bridgeSupported) {
            mainHandler.post {
                if (!disposed) {
                    events.invokeMethod(
                        "event",
                        mapOf(
                            "viewId" to viewId,
                            "json" to """{"type":"error","message":"当前系统 WebView 版本过低，无法打开图表编辑器。"}""",
                        ),
                    )
                }
            }
        } else {
            val initScript =
                "window.webkit={messageHandlers:{drawio:{postMessage:function(m){window.$BRIDGE_NAME.postMessage(typeof m==='string'?m:JSON.stringify(m));}}}};"
            WebViewCompat.addDocumentStartJavaScript(webView, initScript, setOf(EDITOR_ASSET_ORIGIN))
            WebViewCompat.addWebMessageListener(
                webView,
                BRIDGE_NAME,
                setOf(EDITOR_ASSET_ORIGIN),
            ) { _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
                if (disposed || !isMainFrame || sourceOrigin.toString() != EDITOR_ASSET_ORIGIN) {
                    return@addWebMessageListener
                }
                val raw = message.data ?: return@addWebMessageListener
                if (raw.toByteArray(Charsets.UTF_8).size > MAX_EVENT_BYTES) return@addWebMessageListener
                mainHandler.post {
                    if (!disposed) {
                        events.invokeMethod("event", mapOf("viewId" to viewId, "json" to raw))
                    }
                }
            }
            webView.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val url = request.url
                    if (url.scheme == "https" && url.host == "appassets.androidplatform.net") {
                        if (!isTrustedAssetPath(url, EDITOR_ASSET_PREFIX)) {
                            return forbiddenWebResourceResponse()
                        }
                        val cleanUri = Uri.Builder()
                            .scheme("https")
                            .authority("appassets.androidplatform.net")
                            .path(url.path)
                            .build()
                        return assetLoader.shouldInterceptRequest(cleanUri) ?: forbiddenWebResourceResponse()
                    }
                    // Only remote subframe requests may hit the network (embed.diagrams.net canvas).
                    return if (!request.isForMainFrame && url.scheme == "https") null else forbiddenWebResourceResponse()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val url = request.url ?: return true
                    if (request.isForMainFrame) {
                        return url.toString() != ENTRY_URL || view.url != null
                    }
                    val allowed = url.scheme == "https" && url.host == "embed.diagrams.net" &&
                        (url.port == -1 || url.port == 443) && url.userInfo == null
                    return !allowed
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (disposed || url != ENTRY_URL) return
                    val arg = if (source == null) "null" else JSONObject.quote(source)
                    webView.evaluateJavascript("window.dontskbDrawioOpen($arg);", null)
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail,
                ): Boolean {
                    if (!disposed) {
                        mainHandler.post {
                            events.invokeMethod(
                                "event",
                                mapOf(
                                    "viewId" to viewId,
                                    "json" to """{"type":"error","message":"图表编辑器进程意外退出。"}""",
                                ),
                            )
                        }
                    }
                    return true
                }
            }
            webView.loadUrl(ENTRY_URL)
        }
    }

    override fun getView(): View = webView

    override fun dispose() {
        if (disposed) return
        disposed = true
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(webView, BRIDGE_NAME)
        }
        webView.stopLoading()
        webView.destroy()
    }
}

/** Sandboxed HTML artifact runtime without editor bridge access. */
class HtmlPreviewHost(messenger: BinaryMessenger) : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    private val events = MethodChannel(messenger, "dontskb/html-preview-events")
    private val mainHandler = Handler(Looper.getMainLooper())

    private val views = mutableMapOf<Int, HtmlPreviewPlatformView>()

    init {
        events.setMethodCallHandler { call, result ->
            if (call.method == "setAppearance") {
                val id = call.argument<Int>("viewId")
                val dark = call.argument<Boolean>("dark")
                if (id != null && dark != null) views[id]?.setAppearance(dark)
                result.success(null)
            } else {
                result.notImplemented()
            }
        }
    }

    private fun isValidOrigin(origin: String): Boolean {
        if (origin.toByteArray(Charsets.UTF_8).size > 2048) return false
        val uri = Uri.parse(origin)
        val scheme = uri.scheme?.lowercase() ?: return false
        return (scheme == "http" || scheme == "https") &&
            !uri.host.isNullOrEmpty() &&
            uri.userInfo == null &&
            uri.query == null &&
            uri.fragment == null &&
            (uri.path.isNullOrEmpty() || uri.path == "/")
    }

    override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
        val payload = args as? Map<*, *>
        val html = payload?.get("html") as? String
        if (html == null || html.toByteArray(Charsets.UTF_8).size > 6 * 1024 * 1024) {
            mainHandler.post {
                events.invokeMethod(
                    "status",
                    mapOf("viewId" to viewId, "status" to "error", "externalOriginCount" to 0),
                )
            }
            return SimpleView(TextView(context).apply { text = "HTML 预览不可用。" })
        }
        val rawOrigins = (payload["excludedOrigins"] as? List<*>)?.filterIsInstance<String>() ?: emptyList()
        val validOrigins = rawOrigins.size <= 16 && rawOrigins.all(::isValidOrigin)
        val externalResources = (payload["externalResources"] as? Boolean == true) &&
            rawOrigins.isNotEmpty() && validOrigins
        return HtmlPreviewPlatformView(
            context = context,
            viewId = viewId,
            html = html,
            dark = payload["dark"] == true,
            autoHeight = payload["autoHeight"] == true,
            onDisposed = { views.remove(viewId) },
            externalResources = externalResources,
            excludedOrigins = if (validOrigins) rawOrigins else emptyList(),
            mainHandler = mainHandler,
            events = events,
        ).also { views[viewId] = it }
    }
}

private class HtmlPreviewPlatformView(
    context: Context,
    private val viewId: Int,
    private val html: String,
    private var dark: Boolean,
    private val autoHeight: Boolean,
    private val onDisposed: () -> Unit,
    private val externalResources: Boolean,
    private val excludedOrigins: List<String>,
    private val mainHandler: Handler,
    private val events: MethodChannel,
) : PlatformView {
    private val webView = WebView(context)
    private val assetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
    private var initialized = false
    private var disposed = false
    private var lastReportedHeight: Int? = null

    companion object {
        private const val ENTRY_URL = "${EDITOR_ASSET_ORIGIN}${EDITOR_ASSET_PREFIX}html-preview.html"
        private const val BRIDGE_NAME = "dontskbHtmlPreviewBridge"
    }

    init {
        applyLockedWebSettings(webView.settings)
        if (autoHeight) {
            webView.setBackgroundColor(Color.TRANSPARENT)
            webView.overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            mainHandler.post {
                if (!disposed) {
                    events.invokeMethod(
                        "status",
                        mapOf("viewId" to viewId, "status" to "error", "externalOriginCount" to 0),
                    )
                }
            }
        } else {
            WebViewCompat.addWebMessageListener(
                webView,
                BRIDGE_NAME,
                setOf(EDITOR_ASSET_ORIGIN),
            ) { _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
                if (disposed || !isMainFrame || sourceOrigin.toString() != EDITOR_ASSET_ORIGIN) {
                    return@addWebMessageListener
                }
                val raw = message.data ?: return@addWebMessageListener
                val report = try {
                    JSONObject(raw)
                } catch (_: Exception) {
                    null
                }
                if (report?.optString("type") == "height") {
                    if (!autoHeight) return@addWebMessageListener
                    val rawHeight = report.optDouble("height", Double.NaN)
                    if (!rawHeight.isFinite() || rawHeight <= 0.0) return@addWebMessageListener
                    val clamped = ceil(rawHeight).toInt().coerceIn(80, 2400)
                    val prev = lastReportedHeight
                    if (prev != null && abs(clamped - prev) <= 2) return@addWebMessageListener
                    lastReportedHeight = clamped
                    mainHandler.post {
                        if (!disposed) {
                            events.invokeMethod(
                                "height",
                                mapOf("viewId" to viewId, "height" to clamped),
                            )
                        }
                    }
                    return@addWebMessageListener
                }
                val status = report?.optString("status") ?: "error"
                val count = report?.optInt("externalOriginCount", 0) ?: 0
                val validStatus = if (status in setOf("ready", "blocked", "error", "timeout")) status else "error"
                mainHandler.post {
                    if (!disposed) {
                        events.invokeMethod(
                            "status",
                            mapOf(
                                "viewId" to viewId,
                                "status" to validStatus,
                                "externalOriginCount" to maxOf(0, count),
                            ),
                        )
                    }
                }
            }

            webView.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val url = request.url
                    if (url.scheme == "https" && url.host == "appassets.androidplatform.net") {
                        if (!isTrustedAssetPath(url, EDITOR_ASSET_PREFIX)) {
                            return forbiddenWebResourceResponse()
                        }
                        val cleanUri = Uri.Builder()
                            .scheme("https")
                            .authority("appassets.androidplatform.net")
                            .path(url.path)
                            .build()
                        return assetLoader.shouldInterceptRequest(cleanUri) ?: forbiddenWebResourceResponse()
                    }
                    // Let the sandboxed iframe fetch external resources only when explicitly enabled.
                    if (!request.isForMainFrame && externalResources) {
                        return null
                    }
                    return forbiddenWebResourceResponse()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val url = request.url?.toString() ?: return true
                    if (request.isForMainFrame) {
                        return initialized || url != ENTRY_URL
                    }
                    return url != "about:srcdoc" && url != "about:blank"
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (disposed || initialized || url != ENTRY_URL) return
                    initialized = true
                    val originsJson = JSONArray(excludedOrigins).toString()
                    val script = buildString {
                        append(appearanceScript())
                        if (autoHeight) {
                            append("document.documentElement.style.overscrollBehavior='contain';")
                        }
                        append("Promise.resolve(window.dontskbHtmlPreviewOpen(")
                        append(JSONObject.quote(html))
                        append(",")
                        append(externalResources)
                        append(",")
                        append(originsJson)
                        if (autoHeight) {
                            append(",{autoHeight:true,onHeight:function(h){window.")
                            append(BRIDGE_NAME)
                            append(".postMessage(JSON.stringify({type:'height',height:h}));}}")
                        }
                        append(")).then(function(r){")
                        append("window.$BRIDGE_NAME.postMessage(JSON.stringify(r||{status:'error',externalOriginCount:0}));")
                        append("}).catch(function(){")
                        append("window.$BRIDGE_NAME.postMessage(JSON.stringify({status:'error',externalOriginCount:0}));")
                        append("});")
                    }
                    webView.evaluateJavascript(script, null)
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail,
                ): Boolean {
                    if (!disposed) {
                        mainHandler.post {
                            events.invokeMethod(
                                "status",
                                mapOf("viewId" to viewId, "status" to "error", "externalOriginCount" to 0),
                            )
                        }
                    }
                    return true
                }
            }

            webView.loadUrl(ENTRY_URL)
        }
    }

    // Embedded documents inherit the used color scheme of their iframe element.
    private fun appearanceScript(): String =
        if (dark) "document.documentElement.style.colorScheme='only dark';"
        else "document.documentElement.style.colorScheme='only light';"

    fun setAppearance(value: Boolean) {
        if (dark == value) return
        dark = value
        if (initialized && !disposed) webView.evaluateJavascript(appearanceScript(), null)
    }

    override fun getView(): View = webView

    override fun dispose() {
        if (disposed) return
        disposed = true
        onDisposed()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(webView, BRIDGE_NAME)
        }
        webView.stopLoading()
        webView.destroy()
    }
}

/** Renders an SVG attachment as an image resource in an offline document. */
class SvgPreviewHost(private val messenger: BinaryMessenger) :
    PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
        val payload = args as? Map<*, *>
        val bytes = payload?.get("bytes") as? ByteArray
        val backdrop = (payload?.get("backdrop") as? Number)?.toInt() ?: 0xffffff
        val channel = MethodChannel(messenger, "dontskb/svg-preview/$viewId")
        return SvgPreviewPlatformView(context, bytes, backdrop, channel, mainHandler)
    }
}

private class SvgPreviewPlatformView(
    context: Context,
    bytes: ByteArray?,
    backdrop: Int,
    private val channel: MethodChannel,
    private val mainHandler: Handler,
) : PlatformView {
    private val frame = FrameLayout(context)
    private val webView = WebView(context)
    private var decoded: Boolean? = null
    private var pending: MethodChannel.Result? = null
    private var sourceDataUri: String? = null
    private var magnification = 1.0
    private var disposed = false

    companion object {
        private const val ENTRY_URL = "${EDITOR_ASSET_ORIGIN}/svg-preview/index.html"
        private const val BRIDGE_NAME = "dontskbSvgBridge"
    }

    init {
        frame.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )
        applyLockedWebSettings(webView.settings)
        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "waitForImage" -> {
                    val state = decoded
                    when {
                        state != null -> result.success(state)
                        pending == null -> pending = result
                        else -> result.success(false)
                    }
                }
                "backdrop" -> {
                    val rgb = (call.arguments as? Number)?.toInt()
                    if (decoded != true || rgb == null) {
                        result.error("invalid_preview", null, null)
                        return@setMethodCallHandler
                    }
                    val color = cssColor(rgb)
                    webView.evaluateJavascript(
                        "document.body.style.backgroundColor=${JSONObject.quote(color)};",
                    ) { result.success(null) }
                }
                "zoom" -> {
                    val action = call.arguments as? String
                    if (decoded != true || action == null) {
                        result.error("invalid_preview", null, null)
                        return@setMethodCallHandler
                    }
                    magnification = when (action) {
                        "larger" -> minOf(6.0, magnification * 1.25)
                        "smaller" -> maxOf(0.5, magnification * 0.8)
                        "fit" -> 1.0
                        else -> {
                            result.notImplemented()
                            return@setMethodCallHandler
                        }
                    }
                    webView.evaluateJavascript(
                        "var i=document.querySelector('img');if(i){i.style.transform='scale($magnification)';i.style.transformOrigin='center center';}",
                    ) { result.success(null) }
                }
                else -> result.notImplemented()
            }
        }

        if (bytes == null || bytes.isEmpty() || bytes.size > 6 * 1024 * 1024 ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        ) {
            finish(false)
        } else {
            sourceDataUri = "data:image/svg+xml;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
            val background = cssColor(backdrop)
            val htmlDoc = """
                <!doctype html>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <meta http-equiv="Content-Security-Policy"
                  content="default-src 'none'; script-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
                <style>
                html, body { height: 100%; margin: 0; overflow: auto; }
                body { display: grid; place-items: center; background: $background; }
                img { display: block; max-width: 100%; max-height: 100vh; width: auto; height: auto; }
                </style>
                <img alt="" draggable="false">
            """.trimIndent().toByteArray(Charsets.UTF_8)

            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.addWebMessageListener(
                    webView,
                    BRIDGE_NAME,
                    setOf(EDITOR_ASSET_ORIGIN),
                ) { _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
                    if (!disposed && isMainFrame && sourceOrigin.toString() == EDITOR_ASSET_ORIGIN) {
                        mainHandler.post { finish(message.data == "true") }
                    }
                }
            }

            webView.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse {
                    val uri = request.url
                    if (request.isForMainFrame && uri.toString() == ENTRY_URL) {
                        return WebResourceResponse(
                            "text/html",
                            "utf-8",
                            ByteArrayInputStream(htmlDoc),
                        )
                    }
                    return forbiddenWebResourceResponse()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean = !(request.isForMainFrame && request.url?.toString() == ENTRY_URL && view.url == null)

                override fun onPageFinished(view: WebView, url: String?) {
                    val src = sourceDataUri
                    if (disposed || url != ENTRY_URL || src == null) {
                        finish(false)
                        return
                    }
                    val script = """
                        (async function(){
                          try {
                            var img=document.querySelector('img');
                            img.src=${JSONObject.quote(src)};
                            await img.decode();
                            window.$BRIDGE_NAME.postMessage(String(img.naturalWidth>0&&img.naturalHeight>0));
                          } catch (_) {
                            window.$BRIDGE_NAME.postMessage('false');
                          }
                        })();
                    """.trimIndent()
                    webView.evaluateJavascript(script, null)
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail,
                ): Boolean {
                    finish(false)
                    return true
                }
            }
            webView.loadUrl(ENTRY_URL)
        }
    }

    private fun cssColor(value: Int): String = String.format("#%06x", value and 0xffffff)

    private fun finish(success: Boolean) {
        if (decoded != null) return
        decoded = success
        sourceDataUri = null
        val waiting = pending
        pending = null
        waiting?.success(success)
    }

    override fun getView(): View = frame

    override fun dispose() {
        if (disposed) return
        disposed = true
        pending?.success(false)
        pending = null
        channel.setMethodCallHandler(null)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(webView, BRIDGE_NAME)
        }
        frame.removeAllViews()
        webView.stopLoading()
        webView.destroy()
    }
}

/** Displays compiled blog reader HTML + authorized media resources in an offline WebView. */
class BlogPreviewHost(messenger: BinaryMessenger) : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
    private val events = MethodChannel(messenger, "dontskb/blog-preview-events")
    private val mainHandler = Handler(Looper.getMainLooper())

    private fun readAsset(context: Context, name: String): String? = try {
        context.assets.open("flutter_assets/assets/blog-preview/$name").bufferedReader(Charsets.UTF_8).use {
            it.readText()
        }
    } catch (_: Exception) {
        null
    }

    override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
        val payload = args as? Map<*, *>
        val html = payload?.get("html") as? String
        val content = payload?.get("content") as? Map<*, *>
        val kind = content?.get("kind") as? String
        val shell = readAsset(context, "index.html")
        val renderer = readAsset(context, "preview.js")
        val rawMedia = payload?.get("media") as? List<*>
        val headEnd = shell?.indexOf("<head>")?.let { if (it >= 0) it + "<head>".length else null }
        val bodyEnd = shell?.indexOf("</body>")?.let { if (it >= 0) it else null }
        if (html == null || html.toByteArray(Charsets.UTF_8).size > 8 * 1024 * 1024 ||
            content == null || kind !in setOf("post", "site") ||
            shell == null || renderer == null || headEnd == null || bodyEnd == null ||
            rawMedia == null || rawMedia.size > 100
        ) {
            mainHandler.post { events.invokeMethod("failed", mapOf("viewId" to viewId)) }
            return SimpleView(TextView(context).apply { text = "博客预览不可用。" })
        }

        val media = HashMap<String, Pair<ByteArray, String>>()
        var total = 0L
        val allowedMime = setOf("image/png", "image/jpeg", "image/gif", "image/webp", "image/avif")
        for (entry in rawMedia) {
            val item = entry as? Map<*, *>
            val key = item?.get("key") as? String
            val mime = item?.get("mimeType") as? String
            val bytes = item?.get("bytes") as? ByteArray
            val uuid = try {
                if (key != null) UUID.fromString(key).toString().lowercase() else null
            } catch (_: Exception) {
                null
            }
            if (uuid == null || mime !in allowedMime || bytes == null ||
                bytes.isEmpty() || bytes.size > 20 * 1024 * 1024
            ) {
                mainHandler.post { events.invokeMethod("failed", mapOf("viewId" to viewId)) }
                return SimpleView(TextView(context).apply { text = "博客预览资源无效。" })
            }
            total += bytes.size
            if (total > 64L * 1024 * 1024 || media.containsKey(uuid)) {
                mainHandler.post { events.invokeMethod("failed", mapOf("viewId" to viewId)) }
                return SimpleView(TextView(context).apply { text = "博客预览资源超出限制。" })
            }
            media[uuid] = bytes to mime!!
        }

        val policy = """
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src dontskb-blog-media: blob:; frame-src dontskb-blog-artwork:; form-action 'none'; base-uri 'none'">
            <meta name="referrer" content="no-referrer">
        """.trimIndent()
        val assembled = buildString {
            append(shell.substring(0, headEnd))
            append(policy)
            append(shell.substring(headEnd, bodyEnd))
            append("<script src=\"preview.js\"></script>")
            append(shell.substring(bodyEnd))
        }

        return BlogPreviewPlatformView(
            context = context,
            viewId = viewId,
            documentHtml = assembled.toByteArray(Charsets.UTF_8),
            rendererJs = renderer.toByteArray(Charsets.UTF_8),
            content = content,
            html = html,
            media = media,
            artworks = (payload["artworks"] as? Map<*, *>).orEmpty(),
            mainHandler = mainHandler,
            events = events,
        )
    }
}

private class BlogPreviewPlatformView(
    context: Context,
    private val viewId: Int,
    private val documentHtml: ByteArray,
    private val rendererJs: ByteArray,
    content: Map<*, *>,
    private val html: String,
    private val media: Map<String, Pair<ByteArray, String>>,
    private val artworks: Map<*, *>,
    private val mainHandler: Handler,
    private val events: MethodChannel,
) : PlatformView {
    private val webView = WebView(context)
    private val contentJson = JSONObject(
        content.entries.mapNotNull { (k, v) -> if (k is String) k to v else null }.toMap(),
    ).toString()
    private var failed = false
    private var rendered = false
    private var disposed = false

    companion object {
        private const val ENTRY_URL = "${EDITOR_ASSET_ORIGIN}/blog-preview/index.html"
        private const val RENDERER_URL = "${EDITOR_ASSET_ORIGIN}/blog-preview/preview.js"
        private const val BRIDGE_NAME = "dontskbBlogBridge"
        private const val ARTWORK_CSP = "sandbox allow-scripts; default-src 'none'; " +
            "script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; img-src data: blob:; " +
            "font-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'"
    }

    init {
        applyLockedWebSettings(webView.settings)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        ) {
            mainHandler.post { fail() }
        } else {
            val initScript = """
                (function(){
                  var pending=new Map(), seq=0;
                  window.__dontskbBlogReply=function(id,ok){
                    var r=pending.get(id);
                    if(r){pending.delete(id);r(Boolean(ok));}
                  };
                  window.webkit={messageHandlers:{copyBlogPreviewCode:{postMessage:function(text){
                    return new Promise(function(resolve){
                      var id=++seq;
                      pending.set(id,resolve);
                      window.$BRIDGE_NAME.postMessage(JSON.stringify({type:'copy',id:id,text:String(text==null?'':text)}));
                    });
                  }}}};
                })();
            """.trimIndent()
            WebViewCompat.addDocumentStartJavaScript(webView, initScript, setOf(EDITOR_ASSET_ORIGIN))
            WebViewCompat.addWebMessageListener(
                webView,
                BRIDGE_NAME,
                setOf(EDITOR_ASSET_ORIGIN),
            ) { _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
                if (disposed || !isMainFrame || sourceOrigin.toString() != EDITOR_ASSET_ORIGIN) {
                    return@addWebMessageListener
                }
                val payload = try {
                    JSONObject(message.data ?: "")
                } catch (_: Exception) {
                    return@addWebMessageListener
                }
                when (payload.optString("type")) {
                    "rendered" -> mainHandler.post {
                        if (!disposed && !failed) {
                            if (payload.optBoolean("ok", false)) {
                                events.invokeMethod("ready", mapOf("viewId" to viewId))
                            } else {
                                fail()
                            }
                        }
                    }
                    "copy" -> {
                        val id = payload.optInt("id", 0)
                        val text = payload.optString("text", "")
                        val ok = if (text.toByteArray(Charsets.UTF_8).size <= 8 * 1024 * 1024) {
                            try {
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                clipboard.setPrimaryClip(ClipData.newPlainText("code", text))
                                true
                            } catch (_: Exception) {
                                false
                            }
                        } else {
                            false
                        }
                        mainHandler.post {
                            if (!disposed && id > 0) {
                                webView.evaluateJavascript("window.__dontskbBlogReply?.($id,$ok);", null)
                            }
                        }
                    }
                }
            }

            webView.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val url = request.url
                    // Let WebView decode embedded bytes after the document's own CSP check.
                    if (!request.isForMainFrame && url.scheme == "data") return null
                    if (url.toString() == ENTRY_URL && request.isForMainFrame) {
                        return WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(documentHtml))
                    }
                    if (url.toString() == RENDERER_URL && !request.isForMainFrame) {
                        return WebResourceResponse("application/javascript", "utf-8", ByteArrayInputStream(rendererJs))
                    }
                    if (!request.isForMainFrame && url.scheme == "dontskb-blog-artwork") {
                        val source = artworks[url.toString()] as? String ?: return forbiddenWebResourceResponse()
                        return WebResourceResponse(
                            "text/html", "utf-8", 200, "OK",
                            mapOf("Content-Security-Policy" to ARTWORK_CSP, "Referrer-Policy" to "no-referrer",
                                "Cache-Control" to "no-store"),
                            ByteArrayInputStream(source.toByteArray(Charsets.UTF_8)),
                        )
                    }
                    if (url.scheme == "dontskb-blog-media" && url.host == "preview" &&
                        url.query == null && url.fragment == null
                    ) {
                        val key = url.path?.removePrefix("/")?.let {
                            try {
                                UUID.fromString(it).toString().lowercase()
                            } catch (_: Exception) {
                                null
                            }
                        }
                        val resource = key?.let { media[it] }
                        if (resource != null) {
                            return WebResourceResponse(
                                resource.second,
                                null,
                                ByteArrayInputStream(resource.first),
                            )
                        }
                        mainHandler.post { fail() }
                    }
                    return forbiddenWebResourceResponse()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    if (request.isForMainFrame) return request.url.toString() != ENTRY_URL || view.url != null
                    return request.url.scheme != "dontskb-blog-artwork" || request.url.toString() !in artworks
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    if (disposed || failed || rendered || url != ENTRY_URL) return
                    rendered = true
                    val script = buildString {
                        append("Promise.resolve(globalThis.renderDontsKbBlogPreview(")
                        append(contentJson)
                        append(",")
                        append(JSONObject.quote(html))
                        append(")).then(function(ok){")
                        append("window.$BRIDGE_NAME.postMessage(JSON.stringify({type:'rendered',ok:ok===true}));")
                        append("}).catch(function(){")
                        append("window.$BRIDGE_NAME.postMessage(JSON.stringify({type:'rendered',ok:false}));")
                        append("});")
                    }
                    webView.evaluateJavascript(script, null)
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail,
                ): Boolean {
                    mainHandler.post { fail() }
                    return true
                }
            }

            webView.loadUrl(ENTRY_URL)
        }
    }

    private fun fail() {
        if (disposed || failed) return
        failed = true
        events.invokeMethod("failed", mapOf("viewId" to viewId))
    }

    override fun getView(): View = webView

    override fun dispose() {
        if (disposed) return
        disposed = true
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.removeWebMessageListener(webView, BRIDGE_NAME)
        }
        webView.stopLoading()
        webView.destroy()
    }
}
