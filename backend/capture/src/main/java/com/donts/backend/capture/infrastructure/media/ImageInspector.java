package com.donts.backend.capture.infrastructure.media;

import com.donts.backend.capture.application.port.CaptureAssetInspector;
import com.donts.backend.capture.domain.snapshot.model.ImageMetadata;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Optional;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.springframework.stereotype.Component;

/**
 * 校验光栅图片魔数并从头部安全解析像素宽高的组件，避免全图解压引发内存膨胀。
 */
@Component
public class ImageInspector implements CaptureAssetInspector {
  /**
   * 单边像素允许的最大尺寸。
   */
  private static final int MAX_DIMENSION = 16_384;

  /**
   * 单张图片允许的最大总像素数。
   */
  private static final long MAX_PIXELS = 64_000_000L;

  /**
   * PNG 文件头魔数。
   */
  private static final byte[] PNG_MAGIC =
      new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};

  @Override
  public Optional<ImageMetadata> inspect(byte[] bytes) {
    if (bytes == null || bytes.length < 12) {
      return Optional.empty();
    }
    if (startsWith(bytes, PNG_MAGIC)) {
      return inspectWithReader(bytes, "image/png", "png");
    }
    if (isJpeg(bytes)) {
      return inspectWithReader(bytes, "image/jpeg", "jpg");
    }
    if (isGif(bytes)) {
      return inspectWithReader(bytes, "image/gif", "gif");
    }
    if (isWebp(bytes)) {
      return inspectWebp(bytes);
    }
    if (isAvif(bytes)) {
      return inspectAvif(bytes);
    }
    return Optional.empty();
  }

  private Optional<ImageMetadata> inspectWithReader(
      byte[] bytes, String mediaType, String extension) {
    try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
      if (input == null) {
        return Optional.empty();
      }
      Iterator<ImageReader> readers = ImageIO.getImageReadersByMIMEType(mediaType);
      if (!readers.hasNext()) {
        return Optional.empty();
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(input, true, true);
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        return buildValidMetadata(mediaType, extension, width, height);
      } finally {
        reader.dispose();
      }
    } catch (IOException | RuntimeException _) {
      return Optional.empty();
    }
  }

  private Optional<ImageMetadata> inspectWebp(byte[] bytes) {
    if (bytes.length < 21) {
      return Optional.empty();
    }
    String chunk = ascii(bytes, 12, 4);
    int[] size =
        switch (chunk) {
          case "VP8 " -> parseVp8Lossy(bytes);
          case "VP8L" -> parseVp8Lossless(bytes);
          case "VP8X" -> parseVp8Extended(bytes);
          default -> null;
        };
    if (size == null) {
      return Optional.empty();
    }
    return buildValidMetadata("image/webp", "webp", size[0], size[1]);
  }

  private static int[] parseVp8Lossy(byte[] bytes) {
    if (bytes.length < 30 || bytes[23] != (byte) 0x9D || bytes[24] != 0x01 || bytes[25] != 0x2A) {
      return null;
    }
    int width = u16Le(bytes, 26) & 0x3FFF;
    int height = u16Le(bytes, 28) & 0x3FFF;
    return new int[] {width, height};
  }

  private static int[] parseVp8Lossless(byte[] bytes) {
    if (bytes.length < 25 || bytes[20] != 0x2F) {
      return null;
    }
    int b0 = u8(bytes, 21);
    int b1 = u8(bytes, 22);
    int b2 = u8(bytes, 23);
    int b3 = u8(bytes, 24);
    int width = 1 + (((b1 & 0x3F) << 8) | b0);
    int height = 1 + (((b3 & 0x0F) << 10) | (b2 << 2) | ((b1 & 0xC0) >> 6));
    return new int[] {width, height};
  }

  private static int[] parseVp8Extended(byte[] bytes) {
    if (bytes.length < 30) {
      return null;
    }
    int width = 1 + u24Le(bytes, 24);
    int height = 1 + u24Le(bytes, 27);
    return new int[] {width, height};
  }

  private Optional<ImageMetadata> inspectAvif(byte[] bytes) {
    int[] ispeSize = findIspeBox(bytes, 0, bytes.length, 0);
    if (ispeSize == null) {
      return Optional.empty();
    }
    return buildValidMetadata("image/avif", "avif", ispeSize[0], ispeSize[1]);
  }

  private static int[] findIspeBox(byte[] bytes, int start, int end, int depth) {
    if (depth > 8) {
      return null;
    }
    int offset = start;
    while (offset + 8 <= end) {
      long size = u32Be(bytes, offset);
      int headerSize = 8;
      if (size == 1 && offset + 16 <= end) {
        long extSize = u64Be(bytes, offset + 8);
        if (extSize < 16 || extSize > end - offset) {
          return null;
        }
        size = extSize;
        headerSize = 16;
      } else if (size == 0) {
        size = end - offset;
      }
      if (size < headerSize || offset + size > end) {
        return null;
      }
      int boxEnd = (int) (offset + size);
      String type = ascii(bytes, offset + 4, 4);
      int[] found = inspectAvifBox(bytes, offset, headerSize, boxEnd, type, depth);
      if (found != null) {
        return found;
      }
      offset = boxEnd;
    }
    return null;
  }

  private static int[] inspectAvifBox(
      byte[] bytes, int offset, int headerSize, int boxEnd, String type, int depth) {
    if ("ispe".equals(type) && offset + headerSize + 12 <= boxEnd) {
      long width = u32Be(bytes, offset + headerSize + 4);
      long height = u32Be(bytes, offset + headerSize + 8);
      if (width <= MAX_DIMENSION && height <= MAX_DIMENSION) {
        return new int[] {(int) width, (int) height};
      }
      return null;
    }
    if ("meta".equals(type) && offset + headerSize + 4 <= boxEnd) {
      return findIspeBox(bytes, offset + headerSize + 4, boxEnd, depth + 1);
    }
    if ("iprp".equals(type) || "ipco".equals(type)) {
      return findIspeBox(bytes, offset + headerSize, boxEnd, depth + 1);
    }
    return null;
  }

  private static Optional<ImageMetadata> buildValidMetadata(
      String mediaType, String extension, int width, int height) {
    if (width <= 0
        || height <= 0
        || width > MAX_DIMENSION
        || height > MAX_DIMENSION
        || (long) width * (long) height > MAX_PIXELS) {
      return Optional.empty();
    }
    return Optional.of(new ImageMetadata(mediaType, extension, width, height));
  }

  private static boolean isJpeg(byte[] bytes) {
    return bytes.length >= 3
        && bytes[0] == (byte) 0xFF
        && bytes[1] == (byte) 0xD8
        && bytes[2] == (byte) 0xFF;
  }

  private static boolean isGif(byte[] bytes) {
    if (bytes.length < 6) {
      return false;
    }
    String header = ascii(bytes, 0, 6);
    return "GIF87a".equals(header) || "GIF89a".equals(header);
  }

  private static boolean isWebp(byte[] bytes) {
    return bytes.length >= 16
        && "RIFF".equals(ascii(bytes, 0, 4))
        && "WEBP".equals(ascii(bytes, 8, 4));
  }

  private static boolean isAvif(byte[] bytes) {
    if (bytes.length < 12 || !"ftyp".equals(ascii(bytes, 4, 4))) {
      return false;
    }
    String majorBrand = ascii(bytes, 8, 4);
    if (isAvifBrand(majorBrand)) {
      return true;
    }
    int boxSize = (int) Math.min(bytes.length, u32Be(bytes, 0));
    for (int offset = 16; offset + 4 <= boxSize; offset += 4) {
      if (isAvifBrand(ascii(bytes, offset, 4))) {
        return true;
      }
    }
    return false;
  }

  private static boolean isAvifBrand(String brand) {
    return "avif".equals(brand) || "avis".equals(brand);
  }

  private static boolean startsWith(byte[] bytes, byte[] prefix) {
    if (bytes.length < prefix.length) {
      return false;
    }
    for (int i = 0; i < prefix.length; i++) {
      if (bytes[i] != prefix[i]) {
        return false;
      }
    }
    return true;
  }

  private static String ascii(byte[] bytes, int offset, int length) {
    return new String(bytes, offset, length, StandardCharsets.US_ASCII);
  }

  private static int u8(byte[] bytes, int offset) {
    return Byte.toUnsignedInt(bytes[offset]);
  }

  private static int u16Le(byte[] bytes, int offset) {
    return u8(bytes, offset) | (u8(bytes, offset + 1) << 8);
  }

  private static int u24Le(byte[] bytes, int offset) {
    return u8(bytes, offset) | (u8(bytes, offset + 1) << 8) | (u8(bytes, offset + 2) << 16);
  }

  private static long u32Be(byte[] bytes, int offset) {
    return ((long) u8(bytes, offset) << 24)
        | ((long) u8(bytes, offset + 1) << 16)
        | ((long) u8(bytes, offset + 2) << 8)
        | u8(bytes, offset + 3);
  }

  private static long u64Be(byte[] bytes, int offset) {
    return (u32Be(bytes, offset) << 32) | u32Be(bytes, offset + 4);
  }
}
