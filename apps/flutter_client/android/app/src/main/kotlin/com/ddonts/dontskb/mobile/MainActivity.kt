package com.ddonts.dontskb.mobile

import android.app.Activity
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.widget.Toast
import androidx.core.view.WindowCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMethodCodec
import java.io.ByteArrayOutputStream
import java.io.IOException

class MainActivity : FlutterActivity() {
    companion object {
        private const val REQUEST_SAVE_FILE = 0x444B
        private const val MAX_CLIPBOARD_IMAGE_BYTES = 6 * 1024 * 1024
        private const val MAX_CLIPBOARD_RAW_BYTES = 64 * 1024 * 1024
        private const val MAX_CLIPBOARD_PIXELS = 24_000_000L
    }

    private lateinit var shares: ShareQueue
    private lateinit var updater: MobileUpdater
    private var mermaidRenderer: MermaidRenderer? = null
    private var shareChannel: MethodChannel? = null
    private var pendingSaveBytes: ByteArray? = null
    private var pendingSaveResult: MethodChannel.Result? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        shares = ShareQueue(this)
        updater = MobileUpdater(this)
        receiveShareIntent(intent)
        super.onCreate(savedInstanceState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        receiveShareIntent(intent)
        shareChannel?.invokeMethod("sharesChanged", null)
    }

    override fun onResume() {
        super.onResume()
        shareChannel?.invokeMethod("sharesChanged", null)
    }

    private fun receiveShareIntent(intent: Intent?) {
        try {
            shares.receive(intent)
        } catch (_: Exception) {
            Toast.makeText(
                this,
                "无法接收分享，请检查文件大小后重试。",
                Toast.LENGTH_LONG,
            ).show()
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger
        val registry = flutterEngine.platformViewsController.registry

        registry.registerViewFactory("dontskb/editor", EditorHost(this, messenger))
        registry.registerViewFactory("dontskb/drawio", DrawioHost(messenger))
        registry.registerViewFactory("dontskb/html-preview", HtmlPreviewHost(messenger))
        registry.registerViewFactory("dontskb/svg-preview", SvgPreviewHost(messenger))
        registry.registerViewFactory("dontskb/blog-preview", BlogPreviewHost(messenger))

        MethodChannel(messenger, "dontskb/device_time").setMethodCallHandler { call, result ->
            when (call.method) {
                "timeZone" -> result.success(java.util.TimeZone.getDefault().id)
                else -> result.notImplemented()
            }
        }
        val shareBridge = MethodChannel(messenger, "dontskb/android_share")
        shareBridge.setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "listShares" -> {
                        val origin = call.argument<String>("origin").orEmpty()
                        val owner = call.argument<String>("owner")
                        result.success(shares.listJson(origin, owner))
                    }
                    "readShareFile" -> {
                        val id = call.argument<String>("id").orEmpty()
                        val fileId = call.argument<String>("fileId").orEmpty()
                        val owner = call.argument<String>("owner").orEmpty()
                        val origin = call.argument<String>("origin").orEmpty()
                        result.success(shares.readFile(id, fileId, owner, origin))
                    }
                    "updateShare" -> {
                        val id = call.argument<String>("id").orEmpty()
                        val owner = call.argument<String>("owner").orEmpty()
                        val origin = call.argument<String>("origin").orEmpty()
                        val submissionJson = call.argument<String>("submissionJson")
                        shares.bind(id, owner, origin, submissionJson)
                        result.success(null)
                    }
                    "completeShare" -> {
                        val id = call.argument<String>("id").orEmpty()
                        val owner = call.argument<String>("owner").orEmpty()
                        val origin = call.argument<String>("origin").orEmpty()
                        shares.complete(id, owner, origin)
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            } catch (_: Exception) {
                result.error("share_error", "分享收件箱操作失败，请重试。", null)
            }
        }
        shareChannel = shareBridge

        MethodChannel(messenger, "dontskb/android_updater").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "status" -> result.success(updater.status().toString())
                    "check" -> result.success(updater.check().toString())
                    "automaticCheck" -> {
                        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
                            result.success(null)
                        } else {
                            updater.automaticCheck { status ->
                                runOnUiThread { result.success(status?.toString()) }
                            }
                        }
                    }
                    "download" -> result.success(updater.download().toString())
                    "cancel" -> result.success(updater.cancel().toString())
                    "install" -> {
                        val installIntent = updater.installIntent()
                        if (!packageManager.canRequestPackageInstalls()) {
                            startActivity(
                                Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:$packageName"),
                                ),
                            )
                            result.success("permission")
                        } else {
                            startActivity(installIntent)
                            result.success("installer")
                        }
                    }
                    else -> result.notImplemented()
                }
            } catch (error: Exception) {
                val message = (error as? IllegalStateException)?.message ?: "更新操作未完成，请重试。"
                result.error("updater_error", message, null)
            }
        }

        MethodChannel(messenger, "dontskb/android_files").setMethodCallHandler { call, result ->
            if (call.method != "saveFile") {
                result.notImplemented()
                return@setMethodCallHandler
            }
            if (pendingSaveResult != null) {
                result.error("save_in_progress", "已有文件正在保存。", null)
                return@setMethodCallHandler
            }
            val name = call.argument<String>("name")?.ifBlank { "download" } ?: "download"
            val mimeType = call.argument<String>("mimeType")?.ifBlank { "application/octet-stream" }
                ?: "application/octet-stream"
            val bytes = call.argument<ByteArray>("bytes")
            if (bytes == null) {
                result.error("invalid_file", "没有可保存的文件内容。", null)
                return@setMethodCallHandler
            }
            try {
                pendingSaveBytes = bytes
                pendingSaveResult = result
                val createIntent = Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mimeType)
                    .putExtra(Intent.EXTRA_TITLE, name)
                @Suppress("DEPRECATION")
                startActivityForResult(createIntent, REQUEST_SAVE_FILE)
            } catch (_: Exception) {
                pendingSaveBytes = null
                pendingSaveResult = null
                result.error("save_unavailable", "无法打开文件保存界面。", null)
            }
        }

        MethodChannel(
            messenger,
            "dontskb/pasteboard",
            StandardMethodCodec.INSTANCE,
            messenger.makeBackgroundTaskQueue(),
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "readImage" -> readClipboardImage(result)
                "readCoverFile" -> readClipboardCoverFile(result)
                else -> result.notImplemented()
            }
        }

        MethodChannel(messenger, "dontskb/code-preview").setMethodCallHandler { call, result ->
            if (call.method == "highlight") {
                result.success(null)
            } else {
                result.notImplemented()
            }
        }

        val renderer = mermaidRenderer ?: MermaidRenderer(this).also { mermaidRenderer = it }
        MethodChannel(messenger, "dontskb/mermaid-render").setMethodCallHandler(renderer)
    }

    override fun onDestroy() {
        mermaidRenderer?.dispose()
        mermaidRenderer = null
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQUEST_SAVE_FILE) {
            val bytes = pendingSaveBytes
            val result = pendingSaveResult
            pendingSaveBytes = null
            pendingSaveResult = null
            if (result != null) {
                val uri = data?.data
                if (resultCode != Activity.RESULT_OK || uri == null || bytes == null) {
                    result.success(false)
                    return
                }
                try {
                    contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                        ?: error("Cannot open destination output stream.")
                    result.success(true)
                } catch (_: Exception) {
                    result.error("save_failed", "保存文件失败，请重试。", null)
                }
            }
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun readClipboardCoverFile(result: MethodChannel.Result) {
        try {
            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clip = clipboard.primaryClip
            var file: Uri? = null
            if (clip != null) {
                for (index in 0 until clip.itemCount) {
                    val uri = clip.getItemAt(index).uri ?: continue
                    if (uri.scheme != "content") continue
                    if (file != null) {
                        result.error("multiple_cover_files", "每次只能粘贴一张封面图片。", null)
                        return
                    }
                    file = uri
                }
            }
            if (file == null) {
                result.success(null)
                return
            }
            val displayName = try {
                contentResolver.query(file, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                    ?.use { cursor ->
                        val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (index >= 0 && cursor.moveToFirst()) cursor.getString(index) else null
                    }
            } catch (_: RuntimeException) {
                // An image provider may allow reading its bytes without exposing metadata.
                null
            }
            val name = coverClipboardName(displayName, contentResolver.getType(file))
            if (name == null) {
                result.error("unsupported_cover_file", "封面支持 PNG、JPEG、WebP、GIF 或 AVIF 图片。", null)
                return
            }
            val stream = contentResolver.openInputStream(file) ?: throw IOException()
            val bytes = stream.use { it.readClipboardBytes(MAX_CLIPBOARD_IMAGE_BYTES) }
            when {
                bytes == null -> result.error("clipboard_image_too_large", "封面图片不能超过 6 MiB。", null)
                bytes.isEmpty() -> result.error("empty_cover_file", "封面图片是空文件。", null)
                else -> result.success(mapOf("filename" to name, "bytes" to bytes))
            }
        } catch (_: Exception) {
            result.error("unreadable_cover_file", "无法读取剪贴板中的封面图片，请重新复制。", null)
        }
    }

    private fun readClipboardImage(result: MethodChannel.Result) {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = clipboard?.primaryClip
        if (clip == null || clip.itemCount == 0) {
            result.success(null)
            return
        }
        val uri = clip.getItemAt(0)?.uri
        if (uri == null || uri.scheme != "content") {
            result.success(null)
            return
        }
        val mime = contentResolver.getType(uri)?.lowercase() ?: ""
        if (!mime.startsWith("image/")) {
            result.success(null)
            return
        }
        try {
            val raw = contentResolver.openInputStream(uri)?.use { stream ->
                stream.readClipboardBytes(MAX_CLIPBOARD_RAW_BYTES) ?: run {
                    result.error("clipboard_image_too_large", "截图超过 6 MiB 上传限制。", null)
                    return
                }
            }
            if (raw == null || raw.isEmpty()) {
                result.success(null)
                return
            }
            if (mime == "image/png" && raw.size <= MAX_CLIPBOARD_IMAGE_BYTES) {
                result.success(raw)
                return
            }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
            val pixels = bounds.outWidth.toLong() * bounds.outHeight.toLong()
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || pixels > MAX_CLIPBOARD_PIXELS) {
                result.error("clipboard_image_too_large", "截图超过 6 MiB 上传限制。", null)
                return
            }
            val bitmap = BitmapFactory.decodeByteArray(raw, 0, raw.size)
            if (bitmap == null) {
                result.success(null)
                return
            }
            val png = try {
                ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
            } finally {
                bitmap.recycle()
            }
            if (png.size > MAX_CLIPBOARD_IMAGE_BYTES) {
                result.error("clipboard_image_too_large", "截图超过 6 MiB 上传限制。", null)
                return
            }
            result.success(png)
        } catch (_: Exception) {
            result.success(null)
        }
    }
}
