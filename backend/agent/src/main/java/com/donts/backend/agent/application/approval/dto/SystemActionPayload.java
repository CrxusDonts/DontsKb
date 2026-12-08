package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;

/**
 * 冻结落库的系统操作提案完整载荷：同时固化审阅卡片详情与执行器需要的稳定业务参数。
 *
 * @param detail 面向用户审阅的结构化系统操作详情
 * @param targetId 目标资源标识或创建操作占位标识，可为空
 * @param parameters 冻结的执行参数映射（不含凭据，批准后原样交由领域执行器）
 */
public record SystemActionPayload(
    SystemActionDetail detail, String targetId, Map<String, Object> parameters) {
  public SystemActionPayload {
    if (detail == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    targetId = StringUtils.isBlank(targetId) ? null : targetId.strip();
    parameters =
        parameters == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(parameters));
  }
}
