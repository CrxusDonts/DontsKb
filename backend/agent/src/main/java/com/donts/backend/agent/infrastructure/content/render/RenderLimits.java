package com.donts.backend.agent.infrastructure.content.render;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.io.*;
import java.util.*;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

/**
 * 不信任子进程返回的PNG元数据，读取实际格式和尺寸。
 */
public final class RenderLimits {
  /**
   * 源码字段的结构化诊断指针。
   */
  public static final String SOURCE_POINTER = "/source";

  /**
   * 唯一接受的渲染输出图片格式。
   */
  private static final String FORMAT_PNG = "png";

  /**
   * 单张渲染图片允许的最大字节数（10MiB）。
   */
  private static final int MAX_PNG_BYTES = 10 * 1024 * 1024;

  /**
   * 单张渲染图片允许的最大像素边长。
   */
  private static final int MAX_IMAGE_DIMENSION = 4096;

  /**
   * 单张渲染图片允许的最大总像素数。
   */
  private static final long MAX_IMAGE_PIXELS = 16_000_000L;

  private RenderLimits() {}

  /**
   * 解析远端返回的 PNG，校验字节和像素预算。
   *
   * @param png 原始渲染图片字节
   * @return 带实测宽高的受控页面预览
   */
  public static RenderedPage check(byte[] png) {
    if (png == null || png.length > MAX_PNG_BYTES) {
      throw failure(ArtifactIssueCode.RENDER_CONTENT_FAILED, "单页PNG超过10MiB。");
    }
    try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(png))) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
      if (!readers.hasNext()) {
        throw new IOException();
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(input);
        int width = reader.getWidth(0);
        int height = reader.getHeight(0);
        if (!FORMAT_PNG.equalsIgnoreCase(reader.getFormatName())
            || width < 1
            || height < 1
            || width > MAX_IMAGE_DIMENSION
            || height > MAX_IMAGE_DIMENSION
            || (long) width * height > MAX_IMAGE_PIXELS) {
          throw new IOException();
        }
        if (reader.read(0) == null) {
          throw new IOException();
        }
        return new RenderedPage("", png, width, height);
      } finally {
        reader.dispose();
      }
    } catch (IOException | RuntimeException invalid) {
      if (invalid instanceof ArtifactSourceException issue) {
        throw issue;
      }
      throw failure(ArtifactIssueCode.RENDER_CONTENT_FAILED, "渲染结果不是有效的有界PNG。");
    }
  }

  /**
   * 按固定诊断编码构造针对源码字段的作品异常。
   *
   * @param code    作品诊断编码
   * @param message 对外安全展示的中文诊断说明
   * @return 携带结构化诊断的异常
   */
  public static ArtifactSourceException failure(ArtifactIssueCode code, String message) {
    return new ArtifactSourceException(
        new DraftIssue(code.getCode(), SOURCE_POINTER, message, null, Map.of()));
  }
}
