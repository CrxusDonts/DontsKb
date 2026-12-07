package com.donts.backend.agent.application.task;

import com.donts.backend.agent.application.conversation.ConversationContextUsageCalculator;
import com.donts.backend.agent.application.conversation.ConversationReferences;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.ForkAnchor;
import com.donts.backend.agent.application.conversation.dto.MemoryUpdateEvent;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.ContextDocumentItem;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.memory.port.ConversationMemoryUpdateStore;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.Query;
import com.donts.backend.knowledge.api.KnowledgeSearchApi.SearchHit;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 会话基础读写、排队任务编辑/取消及材料与流分页的应用入口；
 * 统一会话消息的创建、引导、恢复与状态查询已收口至 {@code ConversationMessageService}。
 */
@Service
public class AgentService {
  /**
   * 可信执行身份与原始会话有效性的访问入口。
   */
  private final ExecutionIdentity identity;

  /**
   * 会话生命周期、一致性快照与消息历史持久化端口。
   */
  private final ConversationStore conversations;

  /**
   * 任务聚合控制（排队编辑、取消）与查询持久化端口。
   */
  private final TaskStore tasks;

  /**
   * 任务已闭合流消息分页读取持久化端口。
   */
  private final TaskStreamStore streams;

  /**
   * 任务冻结材料读取持久化端口。
   */
  private final TaskMaterialStore taskMaterials;

  /**
   * 材料分页校验与格式化服务。
   */
  private final KnowledgeMaterials materials;

  /**
   * 会话级工作对象引用检索服务。
   */
  private final ConversationReferences references;

  /**
   * 知识模块公开的搜索入口，不访问知识仓储内部实现。
   */
  private final KnowledgeSearchApi search;

  /** 会话最近压缩记录只读查询端口，用于计算快照上下文占用与上次压缩统计。 */
  private final ConversationCompactionStore compactions;

  /** 会话与账号生效模型配置的只读解析端口，用于计算快照上下文窗口容量。 */
  private final SessionModelAdmission modelSelections;

  /** 可选注入的执行轨迹只读查询端口，用于在估算模式下纳入活动任务近期工具调用开销。 */
  private final ObjectProvider<ExecutionHistoryStore> executionHistory;

  /** 可选注入的任务模型预算存储端口，用于在快照内聚合已结算 Prompt 缓存命中统计。 */
  private final ObjectProvider<TaskBudgetStore> taskBudgets;

  /** 可选注入的会话记忆变更回执只读存储端口，用于在快照内回填带实时撤销态的记忆变更记录。 */
  private final ObjectProvider<ConversationMemoryUpdateStore> memoryUpdates;

  /** Spring 自动装配构造器。 */
  @Autowired
  public AgentService(
      ExecutionIdentity identity,
      ConversationStore conversations,
      TaskStore tasks,
      TaskStreamStore streams,
      TaskMaterialStore taskMaterials,
      KnowledgeMaterials materials,
      ConversationReferences references,
      KnowledgeSearchApi search,
      ConversationCompactionStore compactions,
      SessionModelAdmission modelSelections,
      ObjectProvider<ExecutionHistoryStore> executionHistory,
      ObjectProvider<TaskBudgetStore> taskBudgets,
      ObjectProvider<ConversationMemoryUpdateStore> memoryUpdates) {
    this.identity = identity;
    this.conversations = conversations;
    this.tasks = tasks;
    this.streams = streams;
    this.taskMaterials = taskMaterials;
    this.materials = materials;
    this.references = references;
    this.search = search;
    this.compactions = compactions;
    this.modelSelections = modelSelections;
    this.executionHistory = executionHistory;
    this.taskBudgets = taskBudgets;
    this.memoryUpdates = memoryUpdates;
  }

  /** 兼容既有十二参数构造器，供单元测试直接实例化。 */
  public AgentService(
      ExecutionIdentity identity,
      ConversationStore conversations,
      TaskStore tasks,
      TaskStreamStore streams,
      TaskMaterialStore taskMaterials,
      KnowledgeMaterials materials,
      ConversationReferences references,
      KnowledgeSearchApi search,
      ConversationCompactionStore compactions,
      SessionModelAdmission modelSelections,
      ObjectProvider<ExecutionHistoryStore> executionHistory,
      ObjectProvider<TaskBudgetStore> taskBudgets) {
    this(
        identity,
        conversations,
        tasks,
        streams,
        taskMaterials,
        materials,
        references,
        search,
        compactions,
        modelSelections,
        executionHistory,
        taskBudgets,
        null);
  }

  private static String operation(String id) {
    return UuidStrings.require(id);
  }

  /**
   * 幂等创建会话（不指定初始模型选择）。
   *
   * @param operationId 幂等操作标识
   * @return 会话视图
   */
  public ConversationView create(String operationId) {
    return create(operationId, null);
  }

  /**
   * 幂等创建会话并可选原子绑定初始模型选择。
   *
   * @param operationId 幂等操作标识
   * @param initialSelection 可选初始模型选择
   * @return 会话视图
   */
  public ConversationView create(String operationId, ModelSelection initialSelection) {
    return create(operationId, initialSelection, null);
  }

  /**
   * 幂等创建会话并可选原子绑定初始模型选择与初始审批模式。
   *
   * @param operationId 幂等操作标识
   * @param initialSelection 可选初始模型选择
   * @param initialApprovalMode 可选初始审批模式编码
   * @return 会话视图
   */
  public ConversationView create(
      String operationId, ModelSelection initialSelection, String initialApprovalMode) {
    return create(operationId, initialSelection, initialApprovalMode, null);
  }

  /**
   * 幂等创建会话并可选原子绑定初始模型选择、初始审批模式与初始思考强度覆盖。
   *
   * @param operationId 幂等操作标识
   * @param initialSelection 可选初始模型选择
   * @param initialApprovalMode 可选初始审批模式编码
   * @param initialReasoningEffort 可选初始会话思考强度编码
   * @return 会话视图
   */
  public ConversationView create(
      String operationId,
      ModelSelection initialSelection,
      String initialApprovalMode,
      String initialReasoningEffort) {
    SessionReference session = identity.capture();
    String clientOperationId = operation(operationId);
    ApprovalMode mode =
        initialApprovalMode == null || initialApprovalMode.isBlank()
            ? null
            : ApprovalMode.fromCode(initialApprovalMode.strip());
    String normalizedEffort = normalizeOptionalEffort(initialReasoningEffort);
    return conversations.createConversation(
        session, clientOperationId, initialSelection, mode, normalizedEffort);
  }

  /** 切换本人会话当前审批模式（default | bypass）。 */
  public ConversationView updateApprovalMode(String conversationId, String approvalMode) {
    String ownerId = identity.capture().ownerId();
    ApprovalMode mode = ApprovalMode.fromCode(approvalMode == null ? null : approvalMode.strip());
    return conversations.updateApprovalMode(ownerId, conversationId, mode);
  }

  /** 切换或清除本人会话的思考强度覆盖（null 表示恢复跟随生效模型默认配置）并推送 SSE 同步事件。 */
  @Transactional
  public ConversationView updateReasoningEffort(String conversationId, String reasoningEffort) {
    String ownerId = identity.capture().ownerId();
    String normalized = normalizeOptionalEffort(reasoningEffort);
    conversations.lockForMessage(ownerId, conversationId);
    if (normalized != null) {
      ModelProfileView activeProfile =
          modelSelections
              .effectiveProfile(ownerId, conversationId)
              .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
      if (!activeProfile.effectiveSupportedEfforts().contains(normalized)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return conversations.updateReasoningEffort(ownerId, conversationId, normalized);
  }

  private static String normalizeOptionalEffort(String raw) {
    if (raw == null) {
      return null;
    }
    String normalized = ModelReasoningEffortPolicy.normalizeEffort(raw);
    if (!ModelReasoningEffortPolicy.isCanonicalEffort(normalized)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalized;
  }

  /** 只接受可信设备下的稳定锚点，冻结文本时重新检查来源归属。 */
  public ConversationView forkConversation(String source, String operationId, ForkAnchor anchor) {
    SessionReference session = identity.capture();
    String operation = operation(operationId);
    if (!operation.equalsIgnoreCase(operationId) || anchor == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    anchor.validate();
    return conversations.forkConversation(session, source, operation, anchor);
  }

  /**
   * 列出当前账号最近活跃的会话列表。
   *
   * @return 会话列表
   */
  public List<ConversationView> conversations() {
    String ownerId = identity.capture().ownerId();
    return conversations.conversations(ownerId);
  }

  /** 手动设置会话标题。标题长度按去除首尾空白后的 Unicode 码点计算。 */
  public ConversationView renameConversation(String id, String title) {
    String ownerId = identity.capture().ownerId();
    String normalized = title == null ? "" : stripTitle(title);
    if (normalized.isEmpty()
        || normalized.codePointCount(0, normalized.length()) > 80
        || normalized.codePoints().anyMatch(c -> c == 0 || (c >= 0xD800 && c <= 0xDFFF))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return conversations.renameConversation(ownerId, id, normalized);
  }

  private static String stripTitle(String title) {
    int start = 0;
    int end = title.length();
    while (start < end && titleWhitespace(title.charAt(start))) {
      start++;
    }
    while (end > start && titleWhitespace(title.charAt(end - 1))) {
      end--;
    }
    return title.substring(start, end);
  }

  /** Unicode 空白字符和客户端同样裁剪的 BOM 都位于基本多文种平面。 */
  private static boolean titleWhitespace(char value) {
    return Character.isSpaceChar(value)
        || (value >= '\t' && value <= '\r')
        || value == 0x85
        || value == 0xFEFF;
  }

  /**
   * 在同一只读可重复读事务内读取当前账号指定会话的完整一致同步快照，并基于同一事务视图计算权威上下文占用。
   *
   * @param id 会话标识
   * @return 会话快照
   */
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public ConversationSnapshot snapshot(String id) {
    String ownerId = identity.capture().ownerId();
    ConversationSnapshot base = conversations.snapshot(ownerId, id);
    ConversationCompactionRecord latestCompaction =
        compactions.findLatest(ownerId, id).orElse(null);
    ModelProfileView activeProfile = modelSelections.effectiveProfile(ownerId, id).orElse(null);
    List<ExecutionItem> activeTaskItems = List.of();
    String estimatedTaskId =
        ConversationContextUsageCalculator.activeTaskNeedingEstimatedItems(base);
    ExecutionHistoryStore historyStore =
        executionHistory == null ? null : executionHistory.getIfAvailable();
    if (estimatedTaskId != null && historyStore != null) {
      ExecutionItemPage page = historyStore.executionItems(ownerId, estimatedTaskId, null);
      if (page != null && page.items() != null) {
        activeTaskItems = page.items();
      }
    }
    TaskBudgetStore budgetStore = taskBudgets == null ? null : taskBudgets.getIfAvailable();
    ConversationPromptCacheUsage promptCache =
        budgetStore == null ? null : budgetStore.promptCacheUsage(ownerId, id);
    ConversationContextUsage contextUsage =
        ConversationContextUsageCalculator.calculate(
            base, latestCompaction, activeProfile, activeTaskItems, promptCache);
    ConversationMemoryUpdateStore memoryUpdateStore =
        memoryUpdates == null ? null : memoryUpdates.getIfAvailable();
    List<MemoryUpdateEvent> hydratedMemoryUpdates =
        memoryUpdateStore == null ? List.of() : memoryUpdateStore.listByConversation(ownerId, id);
    return base.toBuilder().contextUsage(contextUsage).memoryUpdates(hydratedMemoryUpdates).build();
  }

  /**
   * 在当前会话范围内按可选关键词与对象类型检索工作对象引用摘要。
   *
   * @param conversationId 会话标识
   * @param query 可选标题关键词
   * @param type 可选对象类型编码
   * @param limit 返回数量上限
   * @return 匹配的工作对象引用摘要列表
   */
  public List<WorkRefSummary> references(
      String conversationId, String query, String type, int limit) {
    String ownerId = identity.capture().ownerId();
    WorkRefType refType =
        type == null || type.isBlank() ? null : WorkRefType.fromCode(type.strip());
    return references.search(ownerId, conversationId, query, refType, limit);
  }

  /**
   * 按可信账号检索可作为上下文引用的知识库文章候选。
   *
   * @param query 搜索关键词（1..200 字符）
   * @return 有界文章候选列表
   */
  public List<ContextDocumentItem> contextDocuments(String query) {
    String owner = identity.capture().ownerId();
    // 查询只提供有界候选；知识模块仍按可信 owner 过滤文档。
    if (query == null || query.isBlank() || query.codePointCount(0, query.length()) > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Query searchQuery =
        Query.builder()
            .q(query.strip())
            .tag(null)
            .rootDocumentId(null)
            .updatedAfter(null)
            .after(null)
            .limit(10)
            .build();
    List<SearchHit> matches = search.search(owner, searchQuery);
    return matches.stream()
        .map(hit -> new ContextDocumentItem(hit.documentId(), hit.title(), hit.snippet()))
        .toList();
  }

  /**
   * 分页读取当前账号任务中的冻结材料。
   *
   * @param task 任务标识
   * @param material 材料标识
   * @param offset UTF-16 字符起始偏移
   * @return 材料分页结果
   */
  public MaterialPage material(String task, String material, int offset) {
    String owner = identity.capture().ownerId();
    MaterialContent content = taskMaterials.readMaterial(owner, task, material);
    return materials.page(owner, content, offset);
  }

  /**
   * 按固定快照游标分页读取任务的已闭合流消息。
   *
   * @param task 任务标识
   * @param cursor 分页游标
   * @return 流消息分页结果
   */
  public StreamMessagePage messages(String task, String cursor) {
    String owner = identity.capture().ownerId();
    return streams.messagePage(owner, task, cursor);
  }

  /**
   * 修改尚未开始执行的排队任务目标并推进目标修订。
   *
   * @param task 任务标识
   * @param operationId 幂等操作标识
   * @param revision 预期目标修订号
   * @param goal 新目标正文
   * @return 更新后的任务快照
   */
  public TaskView edit(String task, String operationId, long revision, String goal) {
    SessionReference session = identity.capture();
    String clientOperationId = operation(operationId);
    String normalizedGoal = TaskPolicy.goal(goal);
    return tasks.editQueued(session, task, clientOperationId, revision, normalizedGoal);
  }

  /** 对当前账号的首次排队任务执行撤回或补充。 */
  public TaskView queueAction(String taskId, QueueAction action) {
    return tasks.queueAction(identity.capture(), taskId, action);
  }

  /**
   * 取消指定任务（非运行态立即取消，运行态转入停止中）。
   *
   * @param id 任务标识
   * @return 最新任务快照
   */
  public TaskView cancel(String id) {
    String ownerId = identity.capture().ownerId();
    return tasks.cancel(ownerId, id);
  }
}
