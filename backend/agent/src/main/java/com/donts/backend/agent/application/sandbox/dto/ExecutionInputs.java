package com.donts.backend.agent.application.sandbox.dto;

import com.donts.backend.agent.application.task.dto.DeliveryTarget;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * 任务级执行约束与输入。
 * @param readOnly 仅允许查询，运行中只能收紧
 * @param deliveries 用户明确指定的必选交付项
 *
 * @param timeZone 发起消息时设备的 IANA 时区，可省略
 * @param inputAssetIds 冻结输入资产 UUID 列表（最多 5 项）
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record ExecutionInputs(
    List<String> inputAssetIds,
    @JsonInclude(JsonInclude.Include.NON_NULL) String timeZone,
    @JsonInclude(JsonInclude.Include.NON_DEFAULT) Boolean readOnly,
    @JsonInclude(JsonInclude.Include.NON_EMPTY) List<DeliveryTarget> deliveries) {
  /** 仅将当前运行时可解析的设备时区交给模型。 */
  private static final Set<String> KNOWN_ZONES = ZoneId.getAvailableZoneIds();

  public ExecutionInputs(List<String> inputAssetIds) {
    this(inputAssetIds, null);
  }

  public ExecutionInputs(List<String> inputAssetIds, String timeZone) {
    this(inputAssetIds, timeZone, false, List.of());
  }

  public ExecutionInputs {
    readOnly = Boolean.TRUE.equals(readOnly);
    if (deliveries == null) {
      deliveries = List.of();
    }
    if (deliveries.size() > 10
        || deliveries.stream().anyMatch(java.util.Objects::isNull)
        || deliveries.stream().map(DeliveryTarget::key).distinct().count() != deliveries.size()
        || (readOnly && !deliveries.isEmpty())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    deliveries = List.copyOf(deliveries);
    timeZone = timeZone != null && KNOWN_ZONES.contains(timeZone) ? timeZone : null;
    inputAssetIds =
        inputAssetIds == null
            ? List.of()
            : inputAssetIds.stream().map(UuidStrings::require).distinct().sorted().toList();
  }

  public boolean constrained() {
    return readOnly || !deliveries.isEmpty();
  }

  public List<DeliveryRequirement> requirements(String taskId, long revision) {
    List<DeliveryRequirement> items = new ArrayList<>();
    items.add(new AnswerRequirement(UUID.randomUUID().toString(), revision, "回答用户问题", true));
    for (DeliveryTarget target : deliveries) {
      items.add(target.requirement(taskId, revision));
    }
    return List.copyOf(items);
  }

  public static ExecutionInputs empty() {
    return new ExecutionInputs(List.of());
  }
}
