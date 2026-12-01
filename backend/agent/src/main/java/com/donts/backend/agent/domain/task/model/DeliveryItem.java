package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Builder;

/**
 * 单项交付的公开投影与核验结果，独立呈现“已交付什么、仍欠什么、原因与下一步”。
 *
 * @param deliveryId 稳定交付项标识
 * @param kind 交付类别稳定编码（answer | output | document_edit | document_create | capture_note | mcp_action）
 * @param label 面向用户的可读交付项名称
 * @param required 是否为本轮必选交付项
 * @param status 当前交付状态稳定编码
 * @param ref 可打开或核对的权威对象引用，尚未产生对象时为 null
 * @param reason 未达成、草稿或阻塞原因编码，已交付时通常为 null
 * @param nextAction 推荐的下一步动作说明或工具名，可为 null
 * @param receiptOperationId 正式业务写入确认后的操作回执标识，未提交写入时为 null
 */
@Builder(toBuilder = true)
public record DeliveryItem(
    String deliveryId,
    String kind,
    String label,
    boolean required,
    String status,
    WorkRef ref,
    String reason,
    String nextAction,
    String receiptOperationId) {
  public DeliveryItem {
    if (deliveryId == null || deliveryId.isBlank() || label == null || label.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    DeliveryKind deliveryKind = DeliveryKind.fromCode(kind);
    DeliveryStatus deliveryStatus = DeliveryStatus.fromCode(status);
    // 草稿产物始终未正式发布，也适用于反序列化历史核验结果。
    if (deliveryKind == DeliveryKind.OUTPUT && deliveryStatus == DeliveryStatus.DRAFT) {
      reason = "output_unpublished";
    }
    deliveryId = deliveryId.strip();
    label = label.strip();
  }

  /**
   * 返回解析后的强类型交付状态枚举。
   *
   * @return 交付状态枚举
   */
  public DeliveryStatus statusEnum() {
    return DeliveryStatus.fromCode(status);
  }

  /**
   * 返回解析后的强类型交付类别枚举。
   *
   * @return 交付类别枚举
   */
  public DeliveryKind kindEnum() {
    return DeliveryKind.fromCode(kind);
  }

  /**
   * 判断该交付项是否已被权威证据确认为正式交付。
   *
   * @return 若状态为 DELIVERED 则返回 true
   */
  @JsonIgnore
  public boolean isDelivered() {
    return statusEnum() == DeliveryStatus.DELIVERED;
  }

  /**
   * 判断该交付项是否正等待用户审批或澄清。
   *
   * @return 若状态为 PENDING_APPROVAL 则返回 true
   */
  @JsonIgnore
  public boolean isPendingApproval() {
    return statusEnum() == DeliveryStatus.PENDING_APPROVAL;
  }
}
