package com.donts.backend.agent.infrastructure.engine.context;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Locale;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.ArrayUtils;
import org.apache.commons.lang3.StringUtils;

/**
 * 多模态预览图片产出时有界缩放器。
 *
 * <p>将返回给模型的图片缩放至长边不超过 1280px，无透明像素时优先以 0.85 质量编码为 JPEG，
 * 含透明像素时保留 PNG，并在超出 150 KB 体积目标时阶梯降质或缩边以控制模型视觉 Token 与请求体开销。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class ImageDownscaler {
  /** 允许的最大长边像素数。 */
  public static final int MAX_EDGE = 1280;

  /** 单张预览图的目标体积上限（150 KiB）。 */
  public static final int TARGET_MAX_BYTES = 150 * 1024;

  /** 默认 JPEG 压缩质量。 */
  public static final float DEFAULT_JPEG_QUALITY = 0.85f;

  /** JPEG 媒体类型常量。 */
  private static final String MEDIA_TYPE_JPEG = "image/jpeg";

  /** PNG 媒体类型常量。 */
  private static final String MEDIA_TYPE_PNG = "image/png";

  /** 不透明图片超限时按序尝试的 JPEG 质量阶梯。 */
  private static final float[] JPEG_QUALITIES = {DEFAULT_JPEG_QUALITY, 0.75f, 0.65f, 0.55f};

  /** 超出体积目标时按序尝试的长边缩边阶梯。 */
  private static final int[] FALLBACK_EDGES = {MAX_EDGE, 1024, 800, 640, 480};

  /**
   * 按长边与字节预算缩放并重编码图片；小图且未超预算时不放大、原样返回。
   *
   * @param rawBytes 原始图片字节数组，不允许为空
   * @param mediaType 原始图片 MIME 类型，可为空
   * @return 缩放编码后的图片结果
   */
  public static ScaledImage downscale(byte[] rawBytes, String mediaType) {
    if (ArrayUtils.isEmpty(rawBytes)) {
      throw new IllegalArgumentException("Image bytes must not be empty");
    }
    String normalizedType = normalizeMediaType(mediaType);
    BufferedImage source;
    try {
      source = ImageIO.read(new ByteArrayInputStream(rawBytes));
    } catch (IOException unreadable) {
      throw new IllegalArgumentException("Failed to decode image bytes", unreadable);
    }
    if (source == null) {
      return new ScaledImage(rawBytes, normalizedType, 0, 0);
    }
    int origWidth = source.getWidth();
    int origHeight = source.getHeight();
    int maxDim = Math.max(origWidth, origHeight);
    if (maxDim <= MAX_EDGE && rawBytes.length <= TARGET_MAX_BYTES) {
      return new ScaledImage(rawBytes, normalizedType, origWidth, origHeight);
    }
    boolean hasAlpha = hasVisibleTransparency(source);
    return hasAlpha
        ? downscalePng(source, origWidth, origHeight)
        : downscaleJpeg(source, origWidth, origHeight);
  }

  private static ScaledImage downscaleJpeg(BufferedImage source, int origWidth, int origHeight) {
    ScaledImage best = null;
    for (int edge : FALLBACK_EDGES) {
      if (best != null && edge >= Math.max(origWidth, origHeight)) {
        continue;
      }
      BufferedImage resized = resizeToFit(source, origWidth, origHeight, edge, false);
      for (float quality : JPEG_QUALITIES) {
        byte[] encoded = encodeJpeg(resized, quality);
        ScaledImage candidate =
            new ScaledImage(encoded, MEDIA_TYPE_JPEG, resized.getWidth(), resized.getHeight());
        best = candidate;
        if (encoded.length <= TARGET_MAX_BYTES) {
          return candidate;
        }
      }
    }
    return best;
  }

  private static ScaledImage downscalePng(BufferedImage source, int origWidth, int origHeight) {
    ScaledImage best = null;
    for (int edge : FALLBACK_EDGES) {
      if (best != null && edge >= Math.max(origWidth, origHeight)) {
        continue;
      }
      BufferedImage resized = resizeToFit(source, origWidth, origHeight, edge, true);
      byte[] encoded = encodePng(resized);
      ScaledImage candidate =
          new ScaledImage(encoded, MEDIA_TYPE_PNG, resized.getWidth(), resized.getHeight());
      best = candidate;
      if (encoded.length <= TARGET_MAX_BYTES) {
        return candidate;
      }
    }
    return best;
  }

  private static BufferedImage resizeToFit(
      BufferedImage source, int origWidth, int origHeight, int maxEdge, boolean alpha) {
    int maxDim = Math.max(origWidth, origHeight);
    double scale = maxDim > maxEdge ? (double) maxEdge / maxDim : 1.0;
    int targetWidth = Math.max(1, (int) Math.round(origWidth * scale));
    int targetHeight = Math.max(1, (int) Math.round(origHeight * scale));
    int imageType = alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB;
    BufferedImage output = new BufferedImage(targetWidth, targetHeight, imageType);
    Graphics2D g2d = output.createGraphics();
    try {
      g2d.setRenderingHint(
          RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
      g2d.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
      g2d.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
      if (!alpha) {
        g2d.setColor(Color.WHITE);
        g2d.fillRect(0, 0, targetWidth, targetHeight);
      }
      g2d.drawImage(source, 0, 0, targetWidth, targetHeight, null);
    } finally {
      g2d.dispose();
    }
    return output;
  }

  private static boolean hasVisibleTransparency(BufferedImage image) {
    if (!image.getColorModel().hasAlpha()) {
      return false;
    }
    int width = image.getWidth();
    int height = image.getHeight();
    for (int y = 0; y < height; y++) {
      for (int x = 0; x < width; x++) {
        int alpha = (image.getRGB(x, y) >>> 24) & 0xFF;
        if (alpha < 255) {
          return true;
        }
      }
    }
    return false;
  }

  private static byte[] encodeJpeg(BufferedImage image, float quality) {
    Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
    if (!writers.hasNext()) {
      throw new IllegalStateException("No JPEG ImageWriter available");
    }
    ImageWriter writer = writers.next();
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ImageOutputStream ios = ImageIO.createImageOutputStream(out)) {
      writer.setOutput(ios);
      ImageWriteParam param = writer.getDefaultWriteParam();
      param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
      param.setCompressionQuality(quality);
      IIOImage iioImage = new IIOImage(image, null, null);
      writer.write(null, iioImage, param);
      ios.flush();
      return out.toByteArray();
    } catch (IOException failed) {
      throw new IllegalStateException("Failed to encode JPEG image", failed);
    } finally {
      writer.dispose();
    }
  }

  private static byte[] encodePng(BufferedImage image) {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try {
      if (!ImageIO.write(image, "png", out)) {
        throw new IllegalStateException("No PNG ImageWriter available");
      }
      return out.toByteArray();
    } catch (IOException failed) {
      throw new IllegalStateException("Failed to encode PNG image", failed);
    }
  }

  private static String normalizeMediaType(String mediaType) {
    if (StringUtils.isBlank(mediaType)) {
      return MEDIA_TYPE_PNG;
    }
    String lower = mediaType.strip().toLowerCase(Locale.ROOT);
    if ("image/jpg".equals(lower)) {
      return MEDIA_TYPE_JPEG;
    }
    return lower;
  }

  /**
   * 缩放编码后的多模态预览图片结果。
   *
   * @param bytes 缩放重编码后的图片字节
   * @param mediaType 输出 MIME 类型（如 image/jpeg 或 image/png）
   * @param width 输出像素宽度
   * @param height 输出像素高度
   */
  public record ScaledImage(byte[] bytes, String mediaType, int width, int height) {}
}
