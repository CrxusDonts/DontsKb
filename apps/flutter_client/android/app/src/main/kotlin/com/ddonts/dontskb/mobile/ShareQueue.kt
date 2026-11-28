package com.ddonts.dontskb.mobile

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** A received URI is copied before its temporary grant can expire. */
class ShareQueue(private val context: Context) {
    private val root = File(context.filesDir, "share-inbox").apply { mkdirs() }
    private val idPattern = Regex("[a-f0-9-]{36}")

    private fun folder(id: String): File {
        require(idPattern.matches(id))
        return File(root, id)
    }

    private fun write(dir: File, data: JSONObject) {
        val atomic = AtomicFile(File(dir, "share.json"))
        val stream = atomic.startWrite()
        try {
            stream.write(data.toString().toByteArray(Charsets.UTF_8))
            atomic.finishWrite(stream)
        } catch (error: Exception) {
            atomic.failWrite(stream)
            throw error
        }
    }

    private fun read(dir: File): JSONObject {
        val data = AtomicFile(File(dir, "share.json"))
            .openRead()
            .bufferedReader(Charsets.UTF_8)
            .use { JSONObject(it.readText()) }
        require(data.optInt("schemaVersion", 1) == 1) {
            "Unsupported share version; original retained"
        }
        return data
    }

    @Synchronized
    fun receive(intent: Intent?) {
        if (intent == null || intent.action !in listOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)) {
            return
        }
        // Consume this activity's intent once, including Activity recreation.
        if (intent.getBooleanExtra("dontskb.received", false)) return
        require(root.listFiles().orEmpty().size < 32) { "Share inbox is full" }
        val id = UUID.randomUUID().toString()
        val dir = folder(id).apply { mkdirs() }
        val files = JSONArray()
        try {
            val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()
            require(text.length <= 1_000_000)
            val uris = ArrayList<Uri>()
            @Suppress("DEPRECATION")
            if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
                uris.addAll(intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty())
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.add(it) }
            }
            intent.clipData?.let { clip ->
                for (i in 0 until clip.itemCount) {
                    clip.getItemAt(i).uri?.let { uri ->
                        if (!uris.contains(uri)) uris.add(uri)
                    }
                }
            }
            require(uris.size <= 8)
            var total = 0L
            for (uri in uris) {
                require(uri.scheme == "content")
                val fileId = UUID.randomUUID().toString()
                var name = "分享图片"
                context.contentResolver.query(
                    uri,
                    arrayOf(OpenableColumns.DISPLAY_NAME),
                    null,
                    null,
                    null,
                )?.use { cursor ->
                    if (cursor.moveToFirst()) name = cursor.getString(0) ?: name
                }
                val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
                val input = context.contentResolver.openInputStream(uri) ?: error("Cannot read share")
                var size = 0L
                File(dir, fileId).outputStream().use { output ->
                    input.use { source ->
                        val buffer = ByteArray(8192)
                        while (true) {
                            val count = source.read(buffer)
                            if (count < 0) break
                            size += count
                            total += count
                            require(size <= 20 * 1024 * 1024 && total <= 50 * 1024 * 1024)
                            output.write(buffer, 0, count)
                        }
                    }
                }
                files.put(
                    JSONObject()
                        .put("id", fileId)
                        .put("name", name.take(255))
                        .put("mimeType", mime)
                        .put("size", size),
                )
            }
            require(text.isNotBlank() || files.length() > 0)
            write(
                dir,
                JSONObject()
                    .put("schemaVersion", 1)
                    .put("id", id)
                    .put("text", text)
                    .put("title", intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().take(300))
                    .put("files", files)
                    .put("receivedAt", System.currentTimeMillis())
                    .put("owner", JSONObject.NULL)
                    .put("origin", JSONObject.NULL)
                    .put("submission", JSONObject.NULL),
            )
            intent.putExtra("dontskb.received", true)
        } catch (error: Exception) {
            dir.deleteRecursively() // Only the incomplete, newly created share owned by this call.
            throw error
        }
    }

    @Synchronized
    fun listJson(origin: String, owner: String? = null): String {
        val result = JSONArray()
        for (dir in root.listFiles().orEmpty().sortedBy { it.name }) {
            val file = File(dir, "share.json")
            if (!file.isFile) continue
            val share = read(dir)
            if (share.isNull("origin") ||
                (share.getString("origin") == origin && share.optString("owner") == owner)
            ) {
                result.put(share)
            }
        }
        return result.toString()
    }

    @Synchronized
    fun readFile(id: String, fileId: String, owner: String, origin: String): ByteArray {
        require(idPattern.matches(fileId))
        val dir = folder(id)
        val share = read(dir)
        require(share.getString("owner") == owner && share.getString("origin") == origin)
        val files = share.getJSONArray("files")
        require((0 until files.length()).any { files.getJSONObject(it).getString("id") == fileId })
        return File(dir, fileId).readBytes()
    }

    @Synchronized
    fun bind(id: String, owner: String, origin: String, submissionJson: String?) {
        val dir = folder(id)
        val share = read(dir)
        require(owner.isNotEmpty())
        require(
            share.isNull("owner") ||
                (share.getString("owner") == owner && share.getString("origin") == origin),
        )
        share.put("owner", owner).put("origin", origin)
        if (submissionJson == null) {
            share.put("submission", JSONObject.NULL)
        } else {
            share.put("submission", JSONObject(submissionJson))
        }
        write(dir, share)
    }

    @Synchronized
    fun complete(id: String, owner: String, origin: String) {
        val dir = folder(id)
        if (!dir.exists()) return
        val share = read(dir)
        require(share.getString("owner") == owner && share.getString("origin") == origin)
        check(dir.deleteRecursively())
    }
}
