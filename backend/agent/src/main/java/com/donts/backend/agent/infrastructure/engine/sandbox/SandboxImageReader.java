package com.donts.backend.agent.infrastructure.engine.sandbox;

import static com.donts.backend.agent.infrastructure.engine.AgentTool.READ_FILE;

import com.donts.backend.agent.application.sandbox.dto.RasterImage;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolCallParam;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.ArrayUtils;
import org.apache.commons.lang3.StringUtils;

/**
 * 负责沙箱 {@code read_file} 的位图路径识别、受控下载、尺寸核验、等比缩放与多模态回执拼装。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class SandboxImageReader {
  /**
   * 图片文件最大字节数（6 MiB）。
   */
  private static final int MAX_IMAGE_BYTES = 6 * 1024 * 1024;

  /**
   * 支持直接通过 read_file 缩放预览的位图后缀集合（小写无前导点）。
   */
  private static final Set<String> IMAGE_EXTENSIONS = Set.of("png", "jpg", "jpeg", "webp", "gif");

  /**
   * 需穿透中止循环的致命沙箱错误编码。
   */
  private static final Set<SandboxFailureCode> RETHROWABLE_FAILURES =
      Set.of(
          SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN,
          SandboxFailureCode.SANDBOX_CREATION_UNKNOWN,
          SandboxFailureCode.SANDBOX_CLEANUP_PENDING,
          SandboxFailureCode.SANDBOX_DEADLINE);

  /**
   * 判断沙箱文件路径是否指向受支持直接预览的位图格式。
   *
   * @param path 沙箱文件路径
   * @return 扩展名命中位图集合返回 {@code true}
   */
  static boolean isImagePath(String path) {
    String extension = FilenameUtils.getExtension(path);
    return StringUtils.isNotEmpty(extension)
        && IMAGE_EXTENSIONS.contains(extension.toLowerCase(Locale.ROOT));
  }

  /**
   * 从沙箱下载图片、执行像素与体积核验并按当前模型视觉能力返回缩放后的图文回执。
   *
   * @param call 原始工具调用参数
   * @param path 目标图片路径
   * @param sandbox 按需沙箱门面
   * @param visionSupported 当前模型是否支持视觉输入
   * @param fatalCheck 返回前致命状态核验回调
   * @return 组装完成的 {@link ToolResultBlock}
   * @throws Exception 下载或致命沙箱状态异常
   */
  static ToolResultBlock readDownscaledImage(
      ToolCallParam call,
      String path,
      DemandSandbox sandbox,
      BooleanSupplier visionSupported,
      Runnable fatalCheck)
      throws Exception {
    String callId = call.getToolUseBlock().getId();
    try {
      byte[] rawBytes = sandbox.downloadFile(path);
      fatalCheck.run();
      if (ArrayUtils.isEmpty(rawBytes)) {
        return imageProblem(callId, "image_empty", "指定的沙箱图片为空或不存在。");
      }
      if (rawBytes.length > MAX_IMAGE_BYTES) {
        return imageProblem(callId, "image_too_large", "沙箱图片超过 6 MiB 大小限制。");
      }
      RasterImage raster = RasterImage.read(rawBytes);
      if (raster == null) {
        return imageProblem(
            callId, "invalid_image", "仅支持合法且有界的 PNG/JPEG/WebP/GIF 图片（<=4096px、<=16M像素）。");
      }
      ImageDownscaler.ScaledImage scaled = downscaleSafely(rawBytes, raster);
      boolean attachImage = visionSupported.getAsBoolean();
      Map<String, Object> metadata = new LinkedHashMap<>();
      metadata.put(SandboxSkillPathResolver.FIELD_PATH, path);
      metadata.put("mimeType", scaled.mediaType());
      metadata.put("width", scaled.width());
      metadata.put("height", scaled.height());
      metadata.put("originalWidth", raster.width());
      metadata.put("originalHeight", raster.height());
      metadata.put("byteSize", scaled.bytes().length);
      metadata.put("visionAttached", attachImage);
      List<ContentBlock> blocks = new ArrayList<>();
      TextBlock metaBlock = TextBlock.builder().text(JsonUtils.toJson(metadata)).build();
      blocks.add(metaBlock);
      if (attachImage) {
        Base64Source source =
            new Base64Source(
                scaled.mediaType(), Base64.getEncoder().encodeToString(scaled.bytes()));
        blocks.add(new ImageBlock(source));
      } else {
        TextBlock omitted = TextBlock.builder().text("当前模型未声明支持图片输入，仅返回图片格式、像素尺寸与字节大小元数据。").build();
        blocks.add(omitted);
      }
      return ToolResultBlock.of(blocks)
          .withState(ToolResultState.SUCCESS)
          .withIdAndName(callId, READ_FILE.getCode());
    } catch (SandboxFailure failed) {
      if (SandboxFailureCode.findByCode(failed.getCode())
          .filter(RETHROWABLE_FAILURES::contains)
          .isPresent()) {
        throw failed;
      }
      return imageProblem(callId, failed.getCode(), "读取沙箱图片失败，请确认路径后重试。");
    }
  }

  private static ImageDownscaler.ScaledImage downscaleSafely(byte[] rawBytes, RasterImage raster) {
    try {
      return ImageDownscaler.downscale(rawBytes, raster.mime());
    } catch (RuntimeException fallback) {
      return new ImageDownscaler.ScaledImage(
          rawBytes, raster.mime(), raster.width(), raster.height());
    }
  }

  private static ToolResultBlock imageProblem(String callId, String code, String message) {
    String json =
        JsonUtils.toJson(Map.of("status", "needs_correction", "code", code, "message", message));
    return ToolResultBlock.text(json)
        .withState(ToolResultState.ERROR)
        .withIdAndName(callId, READ_FILE.getCode());
  }
}
