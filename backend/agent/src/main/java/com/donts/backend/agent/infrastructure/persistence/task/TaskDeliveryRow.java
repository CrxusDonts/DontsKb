package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import lombok.Builder;

/**
 * 任务逐项交付表（agent_task_deliveries）的持久化行记录。
 *
 * @param id 交付项稳定标识
 * @param taskId 所属任务标识
 * @param ownerId 可信账号标识
 * @param goalRevision 所属目标修订号
 * @param ordinal 同目标修订下的排序序号
 * @param kind 交付类别编码
 * @param label 可读交付项名称
 * @param required 是否必选
 * @param status 当前交付状态编码
 * @param requirementJson 强类型 DeliveryRequirement JSON
 * @param evidenceJson 最近一次匹配的证据 JSON，可为空
 * @param workRefJson 关联工作引用 JSON，可为空
 * @param reason 未达成或阻塞原因编码，可为空
 * @param nextAction 推荐下一步动作，可为空
 * @param receiptOperationId 正式业务写入回执操作标识，可为空
 * @param createdAt 创建时刻
 * @param updatedAt 最近更新时刻
 */
@Builder(toBuilder = true)
public record TaskDeliveryRow(
    String id,
    String taskId,
    String ownerId,
    long goalRevision,
    int ordinal,
    String kind,
    String label,
    boolean required,
    String status,
    String requirementJson,
    String evidenceJson,
    String workRefJson,
    String reason,
    String nextAction,
    String receiptOperationId,
    Instant createdAt,
    Instant updatedAt) {
  /**
   * 反序列化持久化的强类型交付要求。
   *
   * @return 交付要求领域对象
   */
  public DeliveryRequirement requirement() {
    return JsonUtils.fromJson(requirementJson, DeliveryRequirement.class);
  }

  /**
   * 转换为公开的逐项交付状态视图。
   *
   * @return 交付项状态对象
   */
  public DeliveryItem item() {
    WorkRef ref =
        workRefJson == null || workRefJson.isBlank()
            ? null
            : JsonUtils.fromJson(workRefJson, WorkRef.class);
    return DeliveryItem.builder()
        .deliveryId(id)
        .kind(kind)
        .label(label)
        .required(required)
        .status(status)
        .ref(ref)
        .reason(reason)
        .nextAction(nextAction)
        .receiptOperationId(receiptOperationId)
        .build();
  }
}
