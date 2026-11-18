package com.donts.backend.agent.application.task.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.UUID;
import lombok.Builder;

/**
 * 用户明确选择的文章任务输入。
 *
 * @param type 用户选择的工作流
 * @param captureId 所选卡片
 * @param captureRevision 所选卡片修订
 * @param sourceMode 材料读取方式
 * @param providedText 用户补充正文
 * @param documentId 所选文章
 * @param baseRevision 已保存文章修订
 * @param blockId 本次替换的图块
 */
@Builder(toBuilder = true)
public record DocumentWorkflowInput(
    String type,
    String captureId,
    Long captureRevision,
    String sourceMode,
    String providedText,
    String documentId,
    Long baseRevision,
    String blockId) {
  /** 从收集卡片准备文章。 */
  public static final String ORGANIZE_CAPTURE = "organize_capture";

  /** 替换既有文章中的一张图。 */
  public static final String REPLACE_DIAGRAM = "replace_article_diagram";

  /** 使用用户补充的正文。 */
  public static final String PROVIDED_TEXT = "provided_text";

  public DocumentWorkflowInput normalized() {
    return switch (type == null ? "" : type) {
      case ORGANIZE_CAPTURE -> normalizeCapture();
      case REPLACE_DIAGRAM -> normalizeDiagram();
      default -> throw invalid();
    };
  }

  private DocumentWorkflowInput normalizeCapture() {
    if (documentId != null
        || baseRevision != null
        || blockId != null
        || captureRevision == null
        || captureRevision < 1) {
      throw invalid();
    }
    String mode = sourceMode == null ? "auto" : sourceMode;
    if (PROVIDED_TEXT.equals(mode)) {
      if (providedText == null
          || providedText.isBlank()
          || providedText.codePointCount(0, providedText.length()) > 20000) {
        throw invalid();
      }
    } else if (!"auto".equals(mode) || providedText != null) {
      throw invalid();
    }
    return toBuilder().captureId(uuid(captureId)).sourceMode(mode).build();
  }

  private DocumentWorkflowInput normalizeDiagram() {
    if (captureId != null
        || captureRevision != null
        || sourceMode != null
        || providedText != null
        || baseRevision == null
        || baseRevision < 1
        || blockId == null
        || blockId.isBlank()
        || blockId.length() > 200
        || blockId.codePoints().anyMatch(Character::isISOControl)) {
      throw invalid();
    }
    return toBuilder().documentId(uuid(documentId)).build();
  }

  public String contextId() {
    return ORGANIZE_CAPTURE.equals(type) ? "capture:" + captureId : documentId;
  }

  public DocumentWorkflowView view(String step) {
    return DocumentWorkflowView.builder()
        .type(type)
        .step(step)
        .captureId(captureId)
        .captureRevision(captureRevision)
        .documentId(documentId)
        .baseRevision(baseRevision)
        .blockId(blockId)
        .build();
  }

  public String digest() {
    return sha256(JsonUtils.toCanonicalJson(this));
  }

  public static String sha256(String value) {
    try {
      byte[] bytes =
          MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(bytes);
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private static String uuid(String input) {
    try {
      return UUID.fromString(input).toString();
    } catch (RuntimeException ignored) {
      throw invalid();
    }
  }

  private static BusinessException invalid() {
    return new BusinessException(ErrorCode.INVALID_INPUT);
  }

  @Override
  public String toString() {
    return "DocumentWorkflowInput[type=" + type + "]";
  }
}
