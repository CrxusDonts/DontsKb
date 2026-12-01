package com.ddonts.dontskb.mobile

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.util.Locale

/** Read at most one byte beyond the limit, even when the provider reports no size. */
internal fun InputStream.readClipboardBytes(limit: Int): ByteArray? {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
    while (true) {
        val remaining = limit - output.size()
        val count = read(buffer, 0, minOf(buffer.size, remaining + 1))
        if (count == -1) return output.toByteArray()
        if (count > remaining) return null
        output.write(buffer, 0, count)
    }
}

/** Keep the provider's basename when available; keep the original format for unnamed screenshots. */
internal fun coverClipboardName(displayName: String?, mimeType: String?): String? {
    val name = displayName?.substringAfterLast('/')?.substringAfterLast('\\')?.trim()
        ?.takeIf { it.isNotBlank() && it != "." && it != ".." && it.none(Char::isISOControl) }
    val extension = when (mimeType?.lowercase(Locale.ROOT)) {
        "image/jpeg", "image/jpg" -> "jpg"
        "image/png" -> "png"
        "image/webp" -> "webp"
        "image/gif" -> "gif"
        "image/avif" -> "avif"
        null, "", "application/octet-stream", "image/*" -> name?.substringAfterLast('.', "")
            ?.lowercase(Locale.ROOT)?.takeIf { it in setOf("png", "jpg", "jpeg", "gif", "webp", "avif") }
        else -> null
    } ?: return null
    return name?.takeIf { it.codePointCount(0, it.length) <= 255 } ?: "封面.$extension"
}
