package com.donts.backend.agent.application.approval;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.port.SystemActionExecutor;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 按领域标识路由 {@code system_action} 提案执行的统一注册表。 */
@Component
public class SystemActionExecutorRegistry {
  /** 按领域标识索引的不可变执行器映射表。 */
  private final Map<String, SystemActionExecutor> executors;

  public SystemActionExecutorRegistry(List<SystemActionExecutor> beans) {
    Map<String, SystemActionExecutor> map = new LinkedHashMap<>();
    if (beans != null) {
      for (SystemActionExecutor executor : beans) {
        if (executor != null && executor.domain() != null) {
          map.put(executor.domain(), executor);
        }
      }
    }
    this.executors = Map.copyOf(map);
  }

  /**
   * 按冻结载荷的领域标识分派到对应执行器并产出权威回执。
   *
   * @param ownerId 归属账号标识
   * @param proposalId 提案标识
   * @param payload 已冻结的系统操作载荷
   * @return 权威执行回执
   */
  public OperationReceipt execute(String ownerId, String proposalId, SystemActionPayload payload) {
    if (payload == null || payload.detail() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    SystemActionExecutor executor = executors.get(payload.detail().domain());
    if (executor == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return executor.execute(ownerId, proposalId, payload);
  }
}
