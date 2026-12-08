package com.donts.backend.agent.interfaces.http.conversation;

import com.donts.backend.agent.application.conversation.ConversationCompactionService;
import com.donts.backend.agent.application.conversation.ConversationMessageService;
import com.donts.backend.agent.application.conversation.dto.CompactConversationCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.MessageAcceptedView;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.material.dto.ContextDocumentItem;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.interfaces.http.conversation.dto.CompactConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.ForkConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.PostMessageRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.RenameConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.TaskActionRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.UpdateApprovalModeRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.UpdateReasoningEffortRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.async.DeferredResult;

/**
 * 会话、统一消息路由、引用检索、排队任务编辑与取消的公开 HTTP 入口； 统一以 {@code POST /conversations/{id}/messages}
 * 承载状态问答、继续、引导与新建任务。
 */
@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class AgentController {
  /** 手动会话上下文压缩 HTTP 异步请求超时（毫秒），覆盖 15 秒门禁排队与 72 秒模型调用且留足 Cloudflare 100 秒与客户端余量。 */
  public static final long COMPACTION_ASYNC_TIMEOUT_MILLIS = 92_000L;

  /** HTTP 响应头：缓存控制。 */
  private static final String CACHE_CONTROL = "Cache-Control";

  /** 禁止客户端与中间代理缓存动态会话状态。 */
  private static final String NO_STORE = "no-store";

  /** 可信身份下的会话基础读写、排队任务控制与材料查询用例入口。 */
  private final AgentService agent;

  /** 统一会话消息受理、幂等重放与意图路由编排服务。 */
  private final ConversationMessageService messages;

  /** 手动会话级上下文压缩异步编排服务。 */
  private final ConversationCompactionService compactions;

  /**
   * 幂等创建会话并可选初始化会话模型选择。
   *
   * @param request 创建会话请求体
   * @return 创建或重放命中的会话视图
   */
  @PostMapping("/conversations")
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<ConversationView> create(@RequestBody CreateConversationRequest request) {
    ConversationView conversation =
        agent.create(
            request.operationId(),
            request.initialModelSelection(),
            request.initialApprovalMode(),
            request.initialReasoningEffort());
    return ApiResponse.success(conversation);
  }

  /** 从已持久化的消息锚点创建独立分支。 */
  @PostMapping("/conversations/{id}/forks")
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<ConversationView> fork(
      @PathVariable String id, @RequestBody ForkConversationRequest request) {
    ConversationView branch = agent.forkConversation(id, request.operationId(), request.anchor());
    return ApiResponse.success(branch);
  }

  /**
   * 手动将当前会话较早对话压缩为结构化交接摘要，原历史消息保留可查。
   *
   * @param id 会话标识
   * @param request 压缩请求体（含幂等 operationId 与可选保留重点说明）
   * @param response HTTP 响应，用于设置 no-store 缓存头
   * @return 异步生成的压缩结果与系统边界消息序号
   */
  @PostMapping("/conversations/{id}/compactions")
  @ResponseStatus(HttpStatus.CREATED)
  public DeferredResult<ApiResponse<ConversationCompactionView>> compact(
      @PathVariable String id,
      @RequestBody CompactConversationRequest request,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    CompactConversationCommand command =
        new CompactConversationCommand(
            request == null ? null : request.operationId(),
            request == null ? null : request.instruction());
    DeferredResult<ApiResponse<ConversationCompactionView>> result =
        new DeferredResult<>(COMPACTION_ASYNC_TIMEOUT_MILLIS);
    AtomicBoolean timedOut = new AtomicBoolean(false);
    CompletableFuture<ConversationCompactionView> future = compactions.compact(id, command);
    result.onTimeout(
        () -> {
          if (timedOut.compareAndSet(false, true)) {
            future.cancel(true);
            result.setErrorResult(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
          }
        });
    future.whenComplete(
        (view, error) -> {
          if (timedOut.get()) {
            return;
          }
          if (error != null) {
            result.setErrorResult(unwrapAsyncError(error));
          } else {
            result.setResult(ApiResponse.success(view));
          }
        });
    return result;
  }

  private static Throwable unwrapAsyncError(Throwable error) {
    Throwable current = error;
    while ((current instanceof CompletionException || current instanceof ExecutionException)
        && current.getCause() != null) {
      current = current.getCause();
    }
    return current;
  }

  /**
   * 列出当前账号最近活跃的会话列表。
   *
   * @return 会话视图列表
   */
  @GetMapping("/conversations")
  public ApiResponse<List<ConversationView>> list() {
    List<ConversationView> conversations = agent.conversations();
    return ApiResponse.success(conversations);
  }

  /** 更新本人会话标题并返回最新会话视图。 */
  @PutMapping("/conversations/{id}/title")
  public ApiResponse<ConversationView> rename(
      @PathVariable String id, @RequestBody RenameConversationRequest request) {
    ConversationView conversation = agent.renameConversation(id, request.title());
    return ApiResponse.success(conversation);
  }

  /** 切换本人会话审批模式（default | bypass）并推送 SSE 同步事件。 */
  @PutMapping("/conversations/{id}/approval-mode")
  public ApiResponse<ConversationView> updateApprovalMode(
      @PathVariable String id, @RequestBody UpdateApprovalModeRequest request) {
    ConversationView conversation =
        agent.updateApprovalMode(id, request == null ? null : request.approvalMode());
    return ApiResponse.success(conversation);
  }

  /** 切换或清除本人会话的思考强度覆盖（null 表示恢复跟随生效模型默认配置）并推送 SSE 同步事件。 */
  @PutMapping("/conversations/{id}/reasoning-effort")
  public ApiResponse<ConversationView> updateReasoningEffort(
      @PathVariable String id,
      @RequestBody UpdateReasoningEffortRequest request,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ConversationView conversation = agent.updateReasoningEffort(id, request.reasoningEffort());
    return ApiResponse.success(conversation);
  }

  /**
   * 读取会话完整一致同步快照（含消息、任务、工作引用与最新序号）。
   *
   * @param id 会话标识
   * @return 一致性会话快照
   */
  @GetMapping("/conversations/{id}/snapshot")
  public ApiResponse<ConversationSnapshot> snapshot(@PathVariable String id) {
    ConversationSnapshot snapshot = agent.snapshot(id);
    return ApiResponse.success(snapshot);
  }

  /**
   * 统一会话消息入口：按显式动作或当前会话上下文分派状态查询、继续、引导、关联修改或新建任务。
   *
   * @param id 会话标识
   * @param request 统一会话消息请求体
   * @return 权威受理回执（含分派结果、用户消息、可选即时状态答复、可选任务与最新序号）
   */
  @PostMapping("/conversations/{id}/messages")
  public ApiResponse<MessageAcceptedView> postMessage(
      @PathVariable String id, @RequestBody PostMessageRequest request) {
    // 1. 解析显式动作编码（未指定时默认 auto），组装不可变应用层受理命令。
    ConversationMessageAction action =
        request.action() == null || request.action().isBlank()
            ? ConversationMessageAction.AUTO
            : ConversationMessageAction.fromCode(request.action().strip());
    PostMessageCommand command =
        PostMessageCommand.builder()
            .conversationId(id)
            .operationId(request.operationId())
            .content(request.content())
            .action(action)
            .targetTaskId(request.targetTaskId())
            .expectedGoalRevision(request.expectedGoalRevision())
            .targetRef(request.targetRef())
            .rework(Boolean.TRUE.equals(request.rework()))
            .contextRefs(request.contextRefs())
            .executionInputs(request.executionInputs())
            .skillIds(request.skillIds())
            .expectedSelectionRevision(request.expectedSelectionRevision())
            .expectedApprovalMode(request.expectedApprovalMode())
            .workflow(request.workflow())
            .documentDraft(request.documentDraft())
            .replaceTaskId(request.replaceTaskId())
            .replaceTaskRevision(request.replaceTaskRevision())
            .build();
    // 2. 交由会话消息服务执行幂等核对、无副作用状态答复或原子任务入队。
    MessageAcceptedView accepted = messages.postMessage(command);
    return ApiResponse.success(accepted);
  }

  /**
   * 在本人会话范围内按关键词与类型有界检索可引用的历史工作对象摘要。
   *
   * @param id 会话标识
   * @param q 可选标题或键关键词
   * @param type 可选工作对象类型过滤（material | document | capture | output | proposal | task）
   * @param limit 返回数量上限（默认 50，最大 100）
   * @return 匹配的工作引用摘要列表
   */
  @GetMapping("/conversations/{id}/references")
  public ApiResponse<List<WorkRefSummary>> references(
      @PathVariable String id,
      @RequestParam(required = false) String q,
      @RequestParam(required = false) String type,
      @RequestParam(defaultValue = "50") int limit) {
    List<WorkRefSummary> found = agent.references(id, q, type, limit);
    return ApiResponse.success(found);
  }

  /**
   * 取消指定任务（排队/等待/受阻立即取消，运行中转入停止中）。
   *
   * @param id 任务标识
   * @return 最新任务快照
   */
  @PostMapping("/tasks/{id}/cancel")
  public ApiResponse<TaskView> cancel(@PathVariable String id) {
    TaskView task = agent.cancel(id);
    return ApiResponse.success(task);
  }

  /** 原子撤回排队任务或将其正文补充到当前执行。 */
  @PostMapping("/tasks/{id}/queue-action")
  public ApiResponse<TaskView> queueAction(
      @PathVariable String id, @RequestBody QueueAction request) {
    TaskView task = agent.queueAction(id, request);
    return ApiResponse.success(task);
  }

  /**
   * 检索当前账号可作为上下文引用的知识库文章候选。
   *
   * @param q 搜索关键词
   * @return 文章候选列表
   */
  @GetMapping("/context-documents")
  public ApiResponse<List<ContextDocumentItem>> context(@RequestParam String q) {
    List<ContextDocumentItem> documents = agent.contextDocuments(q);
    return ApiResponse.success(documents);
  }

  /**
   * 分页读取任务的冻结材料正文。
   *
   * @param id 任务标识
   * @param materialId 材料标识
   * @param offset UTF-16 字符起始偏移
   * @return 材料分页结果
   */
  @GetMapping("/tasks/{id}/materials/{materialId}")
  public ApiResponse<MaterialPage> material(
      @PathVariable String id,
      @PathVariable String materialId,
      @RequestParam(defaultValue = "0") int offset) {
    MaterialPage material = agent.material(id, materialId, offset);
    return ApiResponse.success(material);
  }

  /**
   * 按固定会话快照游标分页读取任务的已闭合流消息。
   *
   * @param id 任务标识
   * @param cursor 分页游标
   * @return 流消息分页结果
   */
  @GetMapping("/tasks/{id}/messages")
  public ApiResponse<StreamMessagePage> messages(
      @PathVariable String id, @RequestParam String cursor) {
    StreamMessagePage page = agent.messages(id, cursor);
    return ApiResponse.success(page);
  }

  /**
   * 修改尚未开始执行的排队任务目标并递增目标修订。
   *
   * @param id 任务标识
   * @param request 编辑请求体
   * @return 更新后的任务快照
   */
  @PatchMapping("/tasks/{id}")
  public ApiResponse<TaskView> edit(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    TaskView task =
        agent.edit(id, request.operationId(), request.baseRevision(), request.instruction());
    return ApiResponse.success(task);
  }
}
