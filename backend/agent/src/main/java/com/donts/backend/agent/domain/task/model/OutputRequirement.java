package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;

/**
 * 工作区文件产物交付要求；仅正式发布记录可判定已交付，未发布草稿严格保留为草稿态。
 *
 * @param deliveryId 稳定交付项标识
 * @param goalRevision 所属目标修订号
 * @param label 交付项名称
 * @param expectedPath 期望产物相对路径，可为空表示接受任意正式发布产物
 * @param required 是否为本轮必选交付项
 */
public record OutputRequirement(
    String deliveryId, long goalRevision, String label, String expectedPath, boolean required)
    implements DeliveryRequirement {
  /**
   * 缺失正式发布产物时的稳定原因编码。
   */
  private static final String OUTPUT_MISSING = "output_missing";

  public OutputRequirement {
    if (deliveryId == null
        || deliveryId.isBlank()
        || goalRevision < 1
        || label == null
        || label.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    deliveryId = deliveryId.strip();
    label = label.strip();
    expectedPath = expectedPath == null || expectedPath.isBlank() ? null : expectedPath.strip();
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
              published.label() != null && !published.label().isBlank() ? published.label() : label)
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
    if (expectedPath == null) {
      return true;
    }
    return expectedPath.equals(candidate.ref().relativePath());
  }

  private boolean matchesDraft(DraftOutputEvidence candidate) {
    if (candidate.deliveryId() != null && !deliveryId.equals(candidate.deliveryId())) {
      return false;
    }
    if (expectedPath == null || candidate.ref() == null) {
      return true;
    }
    return expectedPath.equals(candidate.ref().relativePath());
  }
}
