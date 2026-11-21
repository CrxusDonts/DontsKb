package com.donts.backend.capture.api;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import lombok.Builder;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集箱后台 AI 理解扩展点（SPI）。
 *
 * <p>由下游智能体模块按需提供实现；缺失实现或当前未配置可用模型时，收集箱降级为 skipped，不阻塞原始收集。
 */
public interface CaptureAiEnricher {
  /**
   * 对单张收集卡片执行摘要、图片理解与自动标签推理。
   *
   * @param request 仅包含必要上下文、图片样本与已有标签词表的有界请求
   * @return 理解结果（ready / skipped / failed）
   */
  EnrichmentResult enrich(EnrichmentRequest request);

  /**
   * AI 理解执行结果状态。
   */
  @Getter
  @RequiredArgsConstructor
  enum EnrichmentOutcome {
    /**
     * 已完成 AI 理解并产出结构化结果。
     */
    READY("ready", "已完成"),
    /**
     * 因未启用或未配置可用模型而跳过，不视为错误。
     */
    SKIPPED("skipped", "已跳过"),
    /**
     * 执行失败，记录受控错误码。
     */
    FAILED("failed", "执行失败");

    /**
     * 协议与持久化使用的稳定小写编码。
     */
    private final String code;

    /**
     * 状态中文说明。
     */
    private final String desc;
  }

  /**
   * 仅供多模态理解的有界图片样本；构造和访问均做防御性复制，{@code toString} 脱敏字节。
   *
   * @param mediaType 已通过魔数校验的白名单图片 MIME 类型
   * @param bytes     有界图片原始字节，不允许为 null
   * @param width     图片像素宽度，未知时为 null
   * @param height    图片像素高度，未知时为 null
   */
  record ImageSample(String mediaType, byte[] bytes, Integer width, Integer height) {
    public ImageSample {
      if (mediaType == null || mediaType.isBlank() || bytes == null || bytes.length == 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      bytes = bytes.clone();
    }

    public ImageSample(String mediaType, byte[] bytes) {
      this(mediaType, bytes, null, null);
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }

    @Override
    public boolean equals(Object other) {
      if (this == other) {
        return true;
      }
      if (other == null || getClass() != other.getClass()) {
        return false;
      }
      ImageSample sample = (ImageSample) other;
      return Objects.equals(mediaType, sample.mediaType)
          && Arrays.equals(bytes, sample.bytes)
          && Objects.equals(width, sample.width)
          && Objects.equals(height, sample.height);
    }

    @Override
    public int hashCode() {
      int result = Objects.hash(mediaType, width, height);
      result = 31 * result + Arrays.hashCode(bytes);
      return result;
    }

    @Override
    public String toString() {
      return "ImageSample[mediaType="
          + mediaType
          + ", byteLength="
          + bytes.length
          + ", width="
          + width
          + ", height="
          + height
          + "]";
    }
  }

  /**
   * 单张收集卡片的 AI 理解输入请求。
   *
   * @param ownerId          可信所属账号标识（供实现方查找当前账号已配置的模型）
   * @param captureId        收集卡片标识
   * @param kind             卡片类型（note/link/quote/image）
   * @param rawText          原始文本内容
   * @param sourceUrl        可选来源 URL（已剥离 userinfo）
   * @param title            用户设置的标题，未设置时为 null
   * @param snapshotTitle    网页快照标题，未提取时为 null
   * @param snapshotSiteName 网页快照站点名，未提取时为 null
   * @param snapshotMarkdown 网页主文 Markdown（已做长度裁剪），未提取时为 null
   * @param entries          卡片已有追记文本列表（按时间升序）
   * @param existingTagNames 当前账号高频已有标签名称（按使用频次降序，供 AI 优先复用一致命名）
   * @param images           最多若干张已校验的有界图片样本
   */
  @Builder
  record EnrichmentRequest(
      String ownerId,
      String captureId,
      String kind,
      String rawText,
      String sourceUrl,
      String title,
      String snapshotTitle,
      String snapshotSiteName,
      String snapshotMarkdown,
      List<String> entries,
      List<String> existingTagNames,
      List<ImageSample> images) {
    public EnrichmentRequest {
      entries = entries == null ? List.of() : List.copyOf(entries);
      existingTagNames = existingTagNames == null ? List.of() : List.copyOf(existingTagNames);
      images = images == null ? List.of() : List.copyOf(images);
    }
  }

  /**
   * AI 理解输出结果。
   *
   * @param outcome      执行状态，不允许为 null
   * @param summary      结构化内容摘要，未产出时为 null
   * @param imageCaption 图片理解或文字识别说明，未产出时为 null
   * @param tags         AI 建议标签列表，规范化与去重由收集模块负责（只写入 origin=ai）
   * @param modelName    实际调用的模型名称，未调用时为 null
   * @param errorCode    失败时的固定受控错误码，非失败时为 null
   */
  @Builder
  record EnrichmentResult(
      EnrichmentOutcome outcome,
      String summary,
      String imageCaption,
      List<String> tags,
      String modelName,
      String errorCode) {
    public EnrichmentResult {
      if (outcome == null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      tags = tags == null ? List.of() : List.copyOf(tags);
    }

    public static EnrichmentResult ready(
        String summary, String imageCaption, List<String> tags, String modelName) {
      return EnrichmentResult.builder()
          .outcome(EnrichmentOutcome.READY)
          .summary(summary)
          .imageCaption(imageCaption)
          .tags(tags)
          .modelName(modelName)
          .errorCode(null)
          .build();
    }

    public static EnrichmentResult skipped() {
      return EnrichmentResult.builder()
          .outcome(EnrichmentOutcome.SKIPPED)
          .summary(null)
          .imageCaption(null)
          .tags(List.of())
          .modelName(null)
          .errorCode(null)
          .build();
    }

    public static EnrichmentResult failed(String errorCode) {
      return EnrichmentResult.builder()
          .outcome(EnrichmentOutcome.FAILED)
          .summary(null)
          .imageCaption(null)
          .tags(List.of())
          .modelName(null)
          .errorCode(errorCode)
          .build();
    }
  }
}
