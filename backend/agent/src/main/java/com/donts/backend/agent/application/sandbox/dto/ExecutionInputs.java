package com.donts.backend.agent.application.sandbox.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * 随本次提交冻结的上传资产及设备时区。
 *
 * @param timeZone 发起消息时设备的 IANA 时区，可省略
 * @param inputAssetIds 冻结输入资产 UUID 列表（最多 5 项）
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record ExecutionInputs(
    List<String> inputAssetIds, @JsonInclude(JsonInclude.Include.NON_NULL) String timeZone) {
  /** 仅将当前运行时可解析的设备时区交给模型。 */
  private static final Set<String> KNOWN_ZONES = ZoneId.getAvailableZoneIds();

  public ExecutionInputs(List<String> inputAssetIds) {
    this(inputAssetIds, null);
  }

  public ExecutionInputs {
    timeZone = timeZone != null && KNOWN_ZONES.contains(timeZone) ? timeZone : null;
    try {
      inputAssetIds =
          inputAssetIds == null
              ? List.of()
              : inputAssetIds.stream()
                  .map(id -> UUID.fromString(id).toString())
                  .distinct()
                  .sorted()
                  .toList();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static ExecutionInputs empty() {
    return new ExecutionInputs(List.of());
  }
}
