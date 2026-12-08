package com.donts.backend.agent.application.approval.port;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;

/**
 * 领域系统操作提案批准后的原子执行端口；每个领域（capture / document / blog / workspace）提供一个实现。
 */
public interface SystemActionExecutor {
  /**
   * 返回当前执行器负责的领域标识（capture | document | blog | workspace）。
   *
   * @return 稳定领域编码
   */
  String domain();

  /**
   * 在批准事务内按冻结载荷执行具体领域写操作，并返回权威回执。
   *
   * @param ownerId 归属账号标识
   * @param proposalId 提案标识（兼做幂等操作键）
   * @param payload 已冻结的系统操作载荷
   * @return 权威执行回执
   */
  OperationReceipt execute(String ownerId, String proposalId, SystemActionPayload payload);
}
