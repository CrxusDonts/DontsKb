package com.donts.backend.agent.application.approval.port;

import com.donts.backend.agent.application.approval.dto.ApprovalSettingsView;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import java.util.Optional;

/** 账号级默认 Agent 审批模式持久化与幂等记录端口。 */
public interface ApprovalSettingsStore {
  /** 读取当前账号的默认审批设置视图（未配置时返回空）。 */
  Optional<ApprovalSettingsView> find(String ownerId);

  /** 初始化（若不存在）并锁定账号设置行，返回当前修订号。 */
  long lock(String ownerId);

  /** 按幂等操作标识和请求指纹查询已提交回执；指纹不一致时抛 OPERATION_CONFLICT。 */
  Optional<ApprovalSettingsView> findOperation(
      String ownerId, String operationId, String fingerprint);

  /** 按期望修订号 CAS 保存默认审批模式，冲突时抛 REVISION_CONFLICT。 */
  ApprovalSettingsView save(String ownerId, long expectedRevision, ApprovalMode mode);

  /** 登记幂等操作回执。 */
  void recordOperation(
      String ownerId, String operationId, String fingerprint, ApprovalSettingsView receipt);
}
