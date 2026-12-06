package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;

/** 会话生命周期、会话消息、可重复读快照、增量事件与会话级工作引用索引的单一职责持久化端口。 */
public interface ConversationStore {
  /** 在受理事务内序列化同会话的幂等检查、控制动作与最终消息。 */
  void lockForMessage(String ownerId, String conversationId);

  /**
   * 幂等创建会话并在同一事务内初始化会话模型选择。
   *
   * @param session 可信设备会话引用
   * @param operationId 幂等操作标识
   * @param initialSelection 可选初始模型选择
   * @return 创建或重放命中的会话视图
   */
  default ConversationView createConversation(
      SessionReference session, String operationId, ModelSelection initialSelection) {
    return createConversation(session, operationId, initialSelection, null);
  }

  /**
   * 幂等创建会话并在同一事务内初始化会话模型选择与审批模式。
   *
   * @param session 可信设备会话引用
   * @param operationId 幂等操作标识
   * @param initialSelection 可选初始模型选择
   * @param initialApprovalMode 可选初始审批模式，空时继承账号默认设置
   * @return 创建或重放命中的会话视图
   */
  default ConversationView createConversation(
      SessionReference session,
      String operationId,
      ModelSelection initialSelection,
      ApprovalMode initialApprovalMode) {
    return createConversation(session, operationId, initialSelection, initialApprovalMode, null);
  }

  /**
   * 幂等创建会话并在同一事务内初始化会话模型选择、审批模式与可选初始思考强度覆盖。
   *
   * @param session 可信设备会话引用
   * @param operationId 幂等操作标识
   * @param initialSelection 可选初始模型选择
   * @param initialApprovalMode 可选初始审批模式，空时继承账号默认设置
   * @param initialReasoningEffort 可选初始会话思考强度覆盖，空时跟随生效模型默认
   * @return 创建或重放命中的会话视图
   */
  ConversationView createConversation(
      SessionReference session,
      String operationId,
      ModelSelection initialSelection,
      ApprovalMode initialApprovalMode,
      String initialReasoningEffort);

  /** 更新会话审批模式并推送会话级 SSE 事件。 */
  default ConversationView updateApprovalMode(
      String ownerId, String conversationId, ApprovalMode approvalMode) {
    throw new UnsupportedOperationException();
  }

  /** 更新或清除会话级思考强度覆盖（null 表示恢复跟随模型默认）并推送会话级 SSE 事件。 */
  default ConversationView updateReasoningEffort(
      String ownerId, String conversationId, String reasoningEffort) {
    throw new UnsupportedOperationException();
  }

  /** 读取会话当前思考强度覆盖（null 表示跟随模型默认）。 */
  default String reasoningEffort(String ownerId, String conversationId) {
    return null;
  }

  /** 在本人会话的稳定消息位置冻结文字前缀，幂等创建独立会话。 */
  ConversationView forkConversation(
      SessionReference session, String source, String operationId, ForkAnchor anchor);

  /** 按原始对话顺序读取分支冻结的只读文字，用于快照与模型上下文。 */
  List<ConversationMessageView> forkHistory(String ownerId, String conversationId);

  /**
   * 列出当前账号最近活跃的会话列表。
   *
   * @param ownerId 可信账号标识
   * @return 会话视图列表
   */
  List<ConversationView> conversations(String ownerId);

  /** 按所有者更新会话标题，并保护手动标题免受首条消息的自动命名覆盖。 */
  ConversationView renameConversation(String ownerId, String conversationId, String title);

  /**
   * 在同一 REPEATABLE READ 事务内读取完整一致的会话快照（会话、消息、任务、工作引用及事件序号）。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 一致性会话快照
   */
  ConversationSnapshot snapshot(String ownerId, String conversationId);

  /**
   * 按游标顺序读取指定序号之后的增量会话事件；游标过期时抛出 AGENT_RESYNC_REQUIRED。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param afterSequence 客户端已同步的最新序号
   * @return 按序排列的 V2 增量事件列表
   */
  List<AgentEventView> events(String ownerId, String conversationId, long afterSequence);

  /**
   * 查询当前会话仍保留的最早可用事件序号。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 最早保留序号
   */
  long firstSequence(String ownerId, String conversationId);

  /**
   * 按幂等操作标识查找会话内已提交的用户消息。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param operationId 幂等操作标识
   * @return 已存在的消息视图及指纹匹配结果，不存在时返回空
   */
  Optional<ConversationMessageView> findMessageByOperation(
      String ownerId, String conversationId, String operationId);

  /**
   * 核对指定幂等操作标识对应的请求指纹；未命中时返回空，命中且指纹一致返回原消息，不一致抛出 OPERATION_CONFLICT。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param operationId 幂等操作标识
   * @param requestFingerprint 规范化请求指纹
   * @return 重放命中的原消息视图
   */
  Optional<ConversationMessageView> findMessageByOperationWithFingerprint(
      String ownerId, String conversationId, String operationId, String requestFingerprint);

  /**
   * 按时间顺序读取指定会话的全部消息历史。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 会话消息列表
   */
  List<ConversationMessageView> messages(String ownerId, String conversationId);

  /**
   * 持久化一条会话消息并在同一事务内追加独立 message 会话事件。
   *
   * @param command 消息写入命令
   * @return 持久化后的消息视图
   */
  ConversationMessageView appendMessage(ConversationMessageCommand command);

  /**
   * 为已受理的用户消息幂等绑定关联任务标识（同一消息重复关联同一任务幂等，冲突抛 OPERATION_CONFLICT）。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param messageId 消息标识
   * @param taskId 关联任务标识
   */
  void linkMessageTask(String ownerId, String conversationId, String messageId, String taskId);

  /**
   * 读取会话当前已提交的最新事件序号。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 最新会话事件序号
   */
  long currentSequence(String ownerId, String conversationId);

  /**
   * 在会话内登记或刷新一个可引用工作对象摘要，支持长会话搜索与跨轮次打开。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param summary 工作对象引用摘要
   */
  void upsertReference(String ownerId, String conversationId, WorkRefSummary summary);

  /**
   * 按可选标题关键词与类型过滤查询会话内的工作对象引用摘要（按最近触达倒序）。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param query 可选标题模糊匹配关键词
   * @param type 可选引用类型过滤
   * @param limit 返回条目上限
   * @return 匹配的工作引用摘要列表
   */
  List<WorkRefSummary> listReferences(
      String ownerId, String conversationId, String query, WorkRefType type, int limit);

  /** 检索会话内已登记的引用，同时返回签发历史句柄所需的持久化行标识。 */
  List<IndexedWorkRef> listIndexedReferences(
      String ownerId, String conversationId, String query, WorkRefType type, int limit);

  /** 按账号、会话及索引行标识精确查找引用。 */
  Optional<WorkRefSummary> findIndexedReference(String ownerId, String conversationId, String id);

  /** 按会话级永久短句柄（如 {@code m1}/{@code d2}）查找已登记引用。 */
  default Optional<IndexedWorkRef> findReferenceByHandle(
      String ownerId, String conversationId, String handle) {
    return Optional.empty();
  }

  /** 按对象类型与稳定对象键查询已分配的会话级短句柄。 */
  default Optional<String> findReferenceHandle(
      String ownerId, String conversationId, String refType, String objectKey) {
    return Optional.empty();
  }

  /** 按冻结材料 UUID 反查本会话内对应的已登记材料引用（兼容历史 UUID）。 */
  default Optional<IndexedWorkRef> findReferenceByMaterialId(
      String ownerId, String conversationId, String materialId) {
    return Optional.empty();
  }

  /** 查询会话内全部材料短句柄到真实材料 UUID 的映射（键为小写短句柄如 {@code m1}）。 */
  default java.util.Map<String, String> findMaterialHandleMap(
      String ownerId, String conversationId) {
    return java.util.Map.of();
  }
}
