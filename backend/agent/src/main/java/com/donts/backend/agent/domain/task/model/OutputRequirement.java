package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Locale;
import lombok.Builder;

/**
 * 工作区文件产物交付要求；仅正式发布记录可判定已交付，未发布草稿严格保留为草稿态。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param expectedPath 期望产物相对路径或文件名
 * @param required 是否为本轮必选交付项
 * @param expectedExtension 仅指定格式时使用的文件扩展名
 */
@Builder
public record OutputRequirement(
    String deliveryId,
    long goalRevision,
    String label,
    String expectedPath,
    boolean required,
    String expectedExtension)
    implements DeliveryRequirement {
  /**
   * 缺失正式发布产物时的稳定原因编码。
   */
  private static final String OUTPUT_MISSING = "output_missing";

  /** 逐项交付的展示名称上限，不改变路径匹配条件。 */
  private static final int MAX_LABEL_LENGTH = 200;

  public OutputRequirement {
    if (deliveryId == null
        || deliveryId.isBlank()
        || goalRevision < 1
        || label == null
        || label.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    deliveryId = deliveryId.strip();
    label = displayLabel(label);
    expectedPath = expectedPath == null || expectedPath.isBlank() ? null : expectedPath.strip();
    expectedExtension =
        expectedExtension == null || expectedExtension.isBlank()
            ? null
            : expectedExtension.strip().toLowerCase(Locale.ROOT);
  }

  public OutputRequirement(
      String deliveryId, long goalRevision, String label, String expectedPath, boolean required) {
    this(deliveryId, goalRevision, label, expectedPath, required, null);
  }

  @Override
  public DeliveryKind deliveryKind() {
    return DeliveryKind.OUTPUT;
  }

  @Override
  public DeliveryItem evaluate(List<DeliveryEvidence> evidence) {
    // 1. 优先识别正式发布的产物证据；即使后续步骤失败，已发布产物仍独立保持 DELIVERED。
    PublishedOutputEvidence published = null;
    DraftOutputEvidence draft = null;
    if (evidence != null) {
      for (DeliveryEvidence item : evidence) {
        if (item instanceof PublishedOutputEvidence candidate && matchesOutput(candidate)) {
          published = candidate;
          break;
        }
        if (item instanceof DraftOutputEvidence candidate && matchesDraft(candidate)) {
          draft = candidate;
        }
      }
    }
    if (published != null) {
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.OUTPUT.getCode())
          .label(
              published.label() != null && !published.label().isBlank()
                  ? displayLabel(published.label())
                  : label)
          .required(required)
          .status(DeliveryStatus.DELIVERED.getCode())
          .ref(published.ref())
          .build();
    }
    // 2. 存在草稿时如实标注 DRAFT，不允许把未发布文件冒充为正式交付。
    if (draft != null) {
      return DeliveryItem.builder()
          .deliveryId(deliveryId)
          .kind(DeliveryKind.OUTPUT.getCode())
          .label(label)
          .required(required)
          .status(DeliveryStatus.DRAFT.getCode())
          .ref(draft.ref())
          .reason(draft.reason())
          .nextAction(AgentToolNames.PUBLISH_WORKSPACE_OUTPUT)
          .build();
    }
    return DeliveryItem.builder()
        .deliveryId(deliveryId)
        .kind(DeliveryKind.OUTPUT.getCode())
        .label(label)
        .required(required)
        .status(DeliveryStatus.INCOMPLETE.getCode())
        .reason(OUTPUT_MISSING)
        .nextAction(AgentToolNames.PUBLISH_WORKSPACE_OUTPUT)
        .build();
  }

  private boolean matchesOutput(PublishedOutputEvidence candidate) {
    if (candidate.deliveryId() != null && !deliveryId.equals(candidate.deliveryId())) {
      return false;
    }
    return matchesPath(candidate.ref().relativePath());
  }

  private boolean matchesDraft(DraftOutputEvidence candidate) {
    if (candidate.deliveryId() != null && !deliveryId.equals(candidate.deliveryId())) {
      return false;
    }
    return candidate.ref() == null
        ? expectedPath == null && expectedExtension == null
        : matchesPath(candidate.ref().relativePath());
  }

  /**
   * 匹配完整相对路径、仅文件名，或未指定文件名时的格式。
   * @param path 已持久化产物相对路径
   * @return 产物是否满足目标文件条件
   */
  public boolean matchesPath(String path) {
    if (expectedPath != null) {
      return expectedPath.equals(path)
          || (!expectedPath.contains("/") && path != null && path.endsWith("/" + expectedPath));
    }
    return expectedExtension == null
        || (path != null && path.toLowerCase(Locale.ROOT).endsWith("." + expectedExtension));
  }

  private static String displayLabel(String raw) {
    String label = raw.strip();
    return label.codePointCount(0, label.length()) <= MAX_LABEL_LENGTH
        ? label
        : label.substring(0, label.offsetByCodePoints(0, MAX_LABEL_LENGTH - 1)) + "…";
  }
}
