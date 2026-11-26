package com.donts.backend.agent.application.sandbox.dto;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

/**
 * 已校验的有界图片属性。
 *
 * @param mime 真实媒体类型
 * @param format 图片格式
 * @param width 像素宽度
 * @param height 像素高度
 */
public record RasterImage(String mime, String format, int width, int height) {
  /** 单边最大像素。 */
  private static final int MAX_IMAGE_DIMENSION = 4096;

  /** 最大总像素。 */
  private static final long MAX_IMAGE_PIXELS = 16_000_000L;

  /** WebP 格式名。 */
  private static final String FORMAT_WEBP = "webp";

  /** WebP 的媒体类型。 */
  private static final String MIME_WEBP = "image/webp";

  /** 模型可读的图片媒体类型。 */
  private static final Set<String> SUPPORTED_TYPES =
      Set.of("image/png", "image/jpeg", "image/gif", MIME_WEBP);

  public static boolean supports(String mime) {
    return mime != null && SUPPORTED_TYPES.contains(mime.toLowerCase(Locale.ROOT));
  }

  public static RasterImage read(byte[] bytes) {
    RasterImage webp = tryDecodeWebp(bytes);
    if (webp != null) {
      return isValidDimensions(webp.width(), webp.height()) ? webp : null;
    }
    try (ImageInputStream stream =
        ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(stream);
      if (!readers.hasNext()) {
        return null;
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(stream);
        String rawFormat =
            reader.getFormatName() == null ? "" : reader.getFormatName().toLowerCase(Locale.ROOT);
        String mime;
        String format;
        switch (rawFormat) {
          case "png" -> {
            mime = "image/png";
            format = "png";
          }
          case "jpeg", "jpg" -> {
            mime = "image/jpeg";
            format = "jpeg";
          }
          case "gif" -> {
            mime = "image/gif";
            format = "gif";
          }
          case FORMAT_WEBP -> {
            mime = MIME_WEBP;
            format = FORMAT_WEBP;
          }
          default -> {
            return null;
          }
        }
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        if (!isValidDimensions(width, height) || reader.read(0) == null) {
          return null;
        }
        return new RasterImage(mime, format, width, height);
      } finally {
        reader.dispose();
      }
    } catch (IOException | RuntimeException invalid) {
      return null;
    }
  }

  private static RasterImage tryDecodeWebp(byte[] bytes) {
    if (bytes.length < 25
        || bytes[0] != 'R'
        || bytes[1] != 'I'
        || bytes[2] != 'F'
        || bytes[3] != 'F'
        || bytes[8] != 'W'
        || bytes[9] != 'E'
        || bytes[10] != 'B'
        || bytes[11] != 'P') {
      return null;
    }
    String chunk = new String(bytes, 12, 4, StandardCharsets.US_ASCII);
    if ("VP8 ".equals(chunk)
        && bytes.length >= 30
        && (bytes[23] & 0xFF) == 0x9D
        && (bytes[24] & 0xFF) == 0x01
        && (bytes[25] & 0xFF) == 0x2A) {
      int width = ((bytes[26] & 0xFF) | ((bytes[27] & 0xFF) << 8)) & 0x3FFF;
      int height = ((bytes[28] & 0xFF) | ((bytes[29] & 0xFF) << 8)) & 0x3FFF;
      return new RasterImage(MIME_WEBP, FORMAT_WEBP, width, height);
    }
    if ("VP8L".equals(chunk) && (bytes[20] & 0xFF) == 0x2F) {
      int bits =
          (bytes[21] & 0xFF)
              | ((bytes[22] & 0xFF) << 8)
              | ((bytes[23] & 0xFF) << 16)
              | ((bytes[24] & 0xFF) << 24);
      int width = (bits & 0x3FFF) + 1;
      int height = ((bits >>> 14) & 0x3FFF) + 1;
      return new RasterImage(MIME_WEBP, FORMAT_WEBP, width, height);
    }
    if ("VP8X".equals(chunk) && bytes.length >= 30) {
      int width = ((bytes[24] & 0xFF) | ((bytes[25] & 0xFF) << 8) | ((bytes[26] & 0xFF) << 16)) + 1;
      int height =
          ((bytes[27] & 0xFF) | ((bytes[28] & 0xFF) << 8) | ((bytes[29] & 0xFF) << 16)) + 1;
      return new RasterImage(MIME_WEBP, FORMAT_WEBP, width, height);
    }
    return null;
  }

  private static boolean isValidDimensions(int width, int height) {
    return width >= 1
        && height >= 1
        && width <= MAX_IMAGE_DIMENSION
        && height <= MAX_IMAGE_DIMENSION
        && (long) width * height <= MAX_IMAGE_PIXELS;
  }
}
