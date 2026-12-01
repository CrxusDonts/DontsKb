package com.ddonts.dontskb.mobile

import java.io.ByteArrayInputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ClipboardFilesTest {
    @Test fun providerNamesUseOnlyBasenameAndKeepOriginalExtension() {
        assertEquals("稿件.JPEG", coverClipboardName("../folder\\稿件.JPEG", "image/jpeg"))
        assertEquals("海边.AVIF", coverClipboardName("海边.AVIF", "application/octet-stream"))
        assertEquals("封面.gif", coverClipboardName(null, "image/gif"))
        assertEquals("封面.webp", coverClipboardName("..", "image/webp"))
        assertNull(coverClipboardName("image.jpg", "application/pdf"))
        assertNull(coverClipboardName("file.heic", "image/heic"))
    }

    @Test fun exactLimitPreservesBytesAndOversizeStopsAtTheFirstExtraByte() {
        val bytes = byteArrayOf(0, -1, 2, 3, 4, 5)
        assertArrayEquals(bytes, bytes.inputStream().readClipboardBytes(6))
        val stream = ByteArrayInputStream(bytes)
        assertNull(stream.readClipboardBytes(3))
        assertEquals(2, stream.available())
    }
}
