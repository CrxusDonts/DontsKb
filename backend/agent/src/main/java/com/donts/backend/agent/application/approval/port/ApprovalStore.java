package com.donts.backend.agent.application.approval.port;

import com.donts.backend.agent.application.approval.dto.ApprovalAction;
import com.donts.backend.agent.application.approval.dto.LockedProposalContext;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PrepareProposalCommand;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.UserInputDetail;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import java.util.Optional;

/**
 * 强类型审批与用户澄清提案的纯持久化端口；所有业务写入编排由应用层 ProposalDecisions 负责，
 * 本端口仅承担会话行锁、agent_idempotency_operations（approval_action）幂等读写、强类型 ProposalContent 编解码、提案状态更新与事件追加。
 */
public interface ApprovalStore {
  /**
   * 在租约围栏内创建或幂等复用一条强类型审批/交互提案，支持可选绑定 deliveryId。
   *
   * @param command 命名提案准备命令
   * @return 创建或命中的提案公开摘要
   */
  ProposalSummary prepare(PrepareProposalCommand command);

  /**
   * 按归属、任务、目标修订与工具调用标识查询既有提案摘要，用于断点恢复复用回执。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param callId 工具调用标识
   * @return 匹配的提案摘要，不存在时返回空
   */
  Optional<ProposalSummary> byCall(String ownerId, String taskId, long goalRevision, String callId);

  /**
   * 按可信账号读取单个提案摘要。
   *
   * @param ownerId 可信账号标识
   * @param proposalId 提案标识
   * @return 提案公开摘要
   */
  ProposalSummary inspect(String ownerId, String proposalId);

  /**
   * 按可信账号列出指定任务的全部提案摘要。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @return 提案摘要列表
   */
  List<ProposalSummary> listForTask(String ownerId, String taskId);

  /**
   * 按可信账号读取并解码提案的强类型冻结内容。
   *
   * @param ownerId 可信账号标识
   * @param proposalId 提案标识
   * @return 强类型提案内容
   */
  ProposalContent readContent(String ownerId, String proposalId);

  /**
   * 按可信账号读取原始提案正文 JSON（已卸载到对象存储时透明读取并校验 SHA-256）。
   *
   * @param ownerId 可信账号标识
   * @param proposalId 提案标识
   * @return 原始提案正文字符串
   */
  String body(String ownerId, String proposalId);

  /**
   * 按可信账号读取用户澄清提案的问题定义与已提交回复详情。
   *
   * @param ownerId 可信账号标识
   * @param proposalId 提案标识
   * @return 用户交互详情
   */
  UserInputDetail userInput(String ownerId, String proposalId);

  /**
   * 在租约围栏内将大体积提案正文卸载为私有附件引用。
   *
   * @param lease 当前运行租约
   * @param proposalId 提案标识
   * @param assetId 私有附件标识
   */
  void offload(RunLease lease, String proposalId, String assetId);

  /**
   * 查询当前运行租约下已决断提案的汇总结果列表，供引擎恢复上下文注入。
   *
   * @param lease 当前运行租约
   * @return 已决断提案结果列表
   */
  List<ProposalResolution> resolutions(RunLease lease);

  /**
   * 按幂等操作标识查询历史上已提交决策对应的提案摘要。
   *
   * @param ownerId 可信账号标识
   * @param operationId 决策操作标识
   * @return 对应提案摘要
   */
  ProposalSummary operation(String ownerId, String operationId);

  /**
   * 在调用方事务内先锁定所属会话，再重读提案、任务状态并一次解码强类型 ProposalContent。
   *
   * @param ownerId 可信账号标识
   * @param proposalId 提案标识
   * @return 锁定后的提案决策上下文
   */
  LockedProposalContext lockForDecision(String ownerId, String proposalId);

  /**
   * 核对决策操作幂等记录；若操作键曾用于其他提案或不同指纹则抛出 OPERATION_CONFLICT。
   *
   * @param ownerId 可信账号标识
   * @param operationId 幂等操作标识
   * @param proposalId 预期提案标识
   * @param expectedFingerprint 预期动作与摘要组合指纹（action:digest）
   * @return 已存在且匹配时返回该提案当前摘要，首次提交返回空
   */
  Optional<ProposalSummary> checkOperation(
      String ownerId, String operationId, String proposalId, String expectedFingerprint);

  /**
   * 在当前事务内登记决策操作幂等记录。
   *
   * @param ownerId 可信账号标识
   * @param operationId 幂等操作标识
   * @param proposalId 关联提案标识
   * @param action 决策动作枚举
   * @param digest 规范化摘要
   */
  void recordOperation(
      String ownerId, String operationId, String proposalId, ApprovalAction action, String digest);

  /**
   * 在当前事务内持久化提案终态、权威回执及可选用户交互响应载荷。
   *
   * @param proposalId 提案标识
   * @param status 目标提案状态
   * @param receipt 权威操作回执，非 APPLIED 时可为空
   * @param response 用户交互响应载荷，仅 user_input 应用时非空
   */
  void markResolved(
      String proposalId,
      ProposalStatus status,
      OperationReceipt receipt,
      UserInputResponse response);

  /**
   * 在当前事务内标记提案由 Bypass 模式自动批准并持久化已应用回执。
   *
   * @param proposalId 提案标识
   * @param receipt 权威操作回执
   */
  default void markAutoApplied(String proposalId, OperationReceipt receipt) {
    markResolved(proposalId, ProposalStatus.APPLIED, receipt, null);
  }

  /**
   * 记录自动收集应用所消费的设备授权标识。
   *
   * @param proposalId 已应用的提案标识
   * @param grantId 收集授权标识
   */
  void recordUsedGrant(String proposalId, String grantId);

  /**
   * 使指定任务其余仍处于 pending 状态的提案统一转入指定失效状态。
   *
   * @param taskId 任务标识
   * @param status 目标状态（如 CANCELLED / EXPIRED）
   */
  void invalidatePending(String taskId, ProposalStatus status);

  /**
   * 检查任务当前目标修订是否仍存在未决提案（pending / executing / unknown）。
   *
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 若仍存在未决提案返回 true
   */
  boolean hasPending(String taskId, long goalRevision);

  /**
   * 完成固定文档工作流任务、写入结果证据并同事务追加 RESULT 会话事件。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param answer 工作流最终答复正文
   * @param evidenceJson 结构化工作流回执证据 JSON
   */
  void completeWorkflowTask(
      String ownerId, String taskId, long goalRevision, String answer, String evidenceJson);

  /**
   * 将任务置为受阻状态并同事务追加会话事件。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param blocker 稳定阻塞原因编码
   * @param eventKind 事件类别
   */
  void blockTask(String ownerId, String taskId, String blocker, ConversationEventKind eventKind);

  /**
   * 若任务当前修订已无未决提案则重新入队并注册提交后队列唤醒，随后追加任务快照事件。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param eventKind 事件类别
   */
  void requeueIfIdleAndNotify(
      String ownerId, String taskId, long goalRevision, ConversationEventKind eventKind);

  /**
   * 在当前事务内刷新任务投影并追加指定类型的任务快照事件。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param eventKind 事件类别
   */
  void appendTaskEvent(String ownerId, String taskId, ConversationEventKind eventKind);
}
