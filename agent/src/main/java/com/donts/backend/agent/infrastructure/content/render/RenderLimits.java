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
  private RenderLimits() {}

  public static RenderedPage check(byte[] png) {
    if (png == null || png.length > 10 * 1024 * 1024) {
      throw failure("RENDER_CONTENT_FAILED", "单页PNG超过10MiB。");
    }
    try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(png))) {
      Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
      if (!readers.hasNext()) {
        throw new IOException();
      }
      ImageReader reader = readers.next();
      try {
        reader.setInput(input);
        int width = reader.getWidth(0), height = reader.getHeight(0);
        if (!reader.getFormatName().equalsIgnoreCase("png")
            || width < 1
            || height < 1
            || width > 4096
            || height > 4096
            || (long) width * height > 16000000) {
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
      throw failure("RENDER_CONTENT_FAILED", "渲染结果不是有效的有界PNG。");
    }
  }

  public static ArtifactSourceException failure(String code, String message) {
    return new ArtifactSourceException(new DraftIssue(code, "/source", message, null, Map.of()));
  }
}
