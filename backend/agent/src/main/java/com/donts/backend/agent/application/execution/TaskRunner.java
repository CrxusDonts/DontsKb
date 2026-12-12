package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.conversation.CitationHandleResolver;
import com.donts.backend.agent.application.conversation.CitationRewritingStreamSink;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.execution.port.DocumentWorkflowRunner;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.AgentEngine;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletionException;
import java.util.function.Supplier;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * 唯一应用层任务执行入口；负责加载不可变 RunInput、路由固定文档工作流或通用 Agent 引擎、
 * 核验会话有效性、执行证据驱动的 TaskDelivery 评估并提交最终任务状态。
 */
@Slf4j
@Service
public class TaskRunner {
  /** 任务读写、租约提交与交付持久化端口。 */
  private final TaskStore tasks;

  /** 基于权威事实的逐项交付核验服务。 */
  private final TaskDelivery delivery;

  /** 底层通用 Agent 执行引擎适配器端口。 */
  private final AgentEngine engine;

  /** 可选固定文档工作流执行端口。 */
  private final ObjectProvider<DocumentWorkflowRunner> workflows;

  /** 设备会话实时有效性校验接口。 */
  private final ExecutionIdentity identity;

  /** 防空转守卫（每次运行收尾必须释放本轮内存计数）。 */
  private final LoopProgressGuard loopGuard;

  /** 可选会话存储端口，用于流式输出边界将短句柄材料引用展开为权威 UUID。 */
  private final ObjectProvider<ConversationStore> conversations;

  /** 可选统一短句柄引用解析器，支持流式展开 m/d/c 短句柄并懒冻结已核验的文档或收集材料。 */
  private final ObjectProvider<CitationHandleResolver> citationResolvers;

  @Autowired
  public TaskRunner(
      TaskStore tasks,
      TaskDelivery delivery,
      AgentEngine engine,
      ObjectProvider<DocumentWorkflowRunner> workflows,
      ExecutionIdentity identity,
      LoopProgressGuard loopGuard,
      ObjectProvider<ConversationStore> conversations,
      ObjectProvider<CitationHandleResolver> citationResolvers) {
    this.tasks = tasks;
    this.delivery = delivery;
    this.engine = engine;
    this.workflows = workflows;
    this.identity = identity;
    this.loopGuard = loopGuard;
    this.conversations = conversations;
    this.citationResolvers = citationResolvers;
  }

  public TaskRunner(
      TaskStore tasks,
      TaskDelivery delivery,
      AgentEngine engine,
      ObjectProvider<DocumentWorkflowRunner> workflows,
      ExecutionIdentity identity,
      LoopProgressGuard loopGuard,
      ObjectProvider<ConversationStore> conversations) {
    this(tasks, delivery, engine, workflows, identity, loopGuard, conversations, null);
  }

  public TaskRunner(
      TaskStore tasks,
      TaskDelivery delivery,
      AgentEngine engine,
      ObjectProvider<DocumentWorkflowRunner> workflows,
      ExecutionIdentity identity,
      LoopProgressGuard loopGuard) {
    this(tasks, delivery, engine, workflows, identity, loopGuard, null, null);
  }

  /**
   * 在受控虚拟线程中完整执行一次已领取的任务运行，并提交权威交付结论与终态。
   *
   * @param lease 调度器领取签发的可信运行租约
   * @param stream 有序流式输出汇聚器
   * @param control 取消与截止时刻控制句柄
   * @param beforeFinish 进入最终数据库提交前的清理回调（停止心跳与清除线程中断位）
   * @param closeStream 正常结束时刷盘并关闭流缓冲的回调
   * @param discardStream 异常或会话撤销时丢弃未提交流缓冲的回调
   * @param stopReason 读取控制通道记录的停机或撤销阻塞原因
   */
  public void run(
      RunLease lease,
      StreamSink stream,
      RunControl control,
      Runnable beforeFinish,
      Runnable closeStream,
      Runnable discardStream,
      Supplier<String> stopReason) {
    RunInput effectiveInput = null;
    try {
      // 1. 按当前租约装载不可变 RunInput，并确保本目标修订已初始化交付要求。
      RunInput loaded = tasks.loadRunInput(lease);
      List<DeliveryRequirement> requirements = delivery.ensureRequirements(loaded);
      effectiveInput =
          loaded.toBuilder()
              .deliveryRequirements(requirements)
              .completedTargets(delivery.completedTargets(loaded))
              .build();
      RunInput executionInput = effectiveInput;

      // 2. 按是否携带固定文档工作流路由执行；通用任务通过流式边界装饰器展开短句柄并回调交付缺口核验。
      StreamSink effectiveStream = wrapCitationStream(stream, executionInput);
      EngineRunResult result;
      if (executionInput.workflow() != null) {
        DocumentWorkflowRunner runner = workflows.getIfAvailable();
        if (runner == null) {
          result =
              new EngineRunResult.Failed(
                  TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode(), "文档工作流执行器未启用。", null);
        } else {
          result = runner.run(executionInput, control);
        }
      } else {
        result =
            engine.execute(
                executionInput,
                effectiveStream,
                control,
                answer -> delivery.assessProgress(executionInput, answer));
      }

      // 3. 停止心跳控制并清除中断位，随后在最终提交前再次核验发起设备会话仍处于激活状态。
      beforeFinish.run();
      if (!isSessionActive(lease)) {
        safeRun(discardStream);
        tasks.finish(lease, null, TaskBlockerCode.SESSION_REVOKED.getCode());
        return;
      }

      // 4. 刷盘并关闭输出流（刷盘失败向上抛出，由异常收尾保留具体阻塞码），
      // 随后基于持久化权威事实执行最终交付评估并原子提交终态。
      effectiveStream.boundary();
      if (closeStream != null) {
        closeStream.run();
      }
      DeliveryAssessment assessment = delivery.assess(executionInput, result);
      String forcedBlocker = resolveForcedBlocker(result, assessment);
      tasks.finish(lease, assessment, forcedBlocker);
    } catch (Exception error) {
      // 5. 异常路径先停止控制并丢弃未刷流，再仍按已有权威事实评估交付，保留此前已发布的正式产物！
      beforeFinish.run();
      safeRun(discardStream);
      Exception unwrapped = unwrap(error);
      String code = classifyFailureCode(lease, stopReason, unwrapped);
      if (TaskBlockerCode.isModelFailure(code)) {
        // 第三方异常消息可能含请求地址或模型响应，仅记录可供关联的标识和异常类型。
        log.warn(
            "Agent 执行异常：taskId={}, runId={}, code={}, causes={}",
            lease.taskId(),
            lease.runId(),
            code,
            causeTypes(unwrapped));
      }
      DeliveryAssessment fallbackAssessment = null;
      if (effectiveInput != null) {
        try {
          EngineRunResult failedResult =
              new EngineRunResult.Failed(code, safeDiagnostic(unwrapped), null);
          fallbackAssessment = delivery.assess(effectiveInput, failedResult);
        } catch (RuntimeException assessmentError) {
          log.warn("异常收尾交付评估降级：taskId={}", lease.taskId());
        }
      }
      try {
        tasks.finish(lease, fallbackAssessment, preferCommittedBlocker(fallbackAssessment, code));
      } catch (Exception finishError) {
        log.warn("任务收尾提交未完成，等待持久租约恢复：taskId={}", lease.taskId());
      }
    } finally {
      // 6. 释放本轮运行在防空转守卫中的内存状态。
      loopGuard.clearRun(lease.taskId(), lease.goalRevision());
    }
  }

  private StreamSink wrapCitationStream(StreamSink stream, RunInput input) {
    CitationHandleResolver resolver =
        citationResolvers == null ? null : citationResolvers.getIfAvailable();
    if (resolver != null) {
      return new CitationRewritingStreamSink(
          stream,
          resolver.liveResolver(input.lease(), input.visibleRefs()),
          resolver.liveInlineRefResolver(input.lease(), input.visibleRefs()));
    }
    ConversationStore convStore = conversations == null ? null : conversations.getIfAvailable();
    if (convStore == null && input.visibleRefs().isEmpty()) {
      return stream;
    }
    return new CitationRewritingStreamSink(
        stream,
        MaterialCitationCanonicalizer.liveResolver(
            convStore, input.lease().ownerId(), input.lease().conversationId()),
        MaterialCitationCanonicalizer.liveInlineRefResolver(
            convStore,
            input.lease().ownerId(),
            input.lease().conversationId(),
            input.visibleRefs()));
  }

  private boolean isSessionActive(RunLease lease) {
    try {
      SessionReference session = new SessionReference(lease.ownerId(), lease.sessionDigest());
      return identity.isActive(session);
    } catch (RuntimeException unavailable) {
      log.warn("设备会话状态检查暂不可用：taskId={}", lease.taskId());
      return false;
    }
  }

  private boolean isSessionExplicitlyRevoked(RunLease lease) {
    // 异常收尾分类路径仅在会话明确返回失效（false）时改判为 session_revoked；
    // 瞬时查询异常返回 false，避免掩盖模型或流刷盘的原始失败原因。
    try {
      SessionReference session = new SessionReference(lease.ownerId(), lease.sessionDigest());
      return !identity.isActive(session);
    } catch (RuntimeException unavailable) {
      log.warn("异常收尾期间设备会话检查暂不可用，保留原始失败码：taskId={}", lease.taskId());
      return false;
    }
  }

  private String classifyFailureCode(RunLease lease, Supplier<String> stopReason, Exception error) {
    String recorded = stopReason == null ? null : stopReason.get();
    if (StringUtils.isNotBlank(recorded)) {
      if (!TaskBlockerCode.EXECUTION_INTERRUPTED.getCode().equals(recorded)
          || isInterruptedFailure(error)) {
        return recorded;
      }
    }
    if (isSessionExplicitlyRevoked(lease)) {
      return TaskBlockerCode.SESSION_REVOKED.getCode();
    }
    if (error instanceof SandboxFailure sandbox) {
      return sandbox.getCode();
    }
    if (error instanceof BusinessException business) {
      return business.getCode().getCode();
    }
    if (isInterruptedFailure(error)) {
      return TaskBlockerCode.EXECUTION_STOPPED.getCode();
    }
    IncompleteModelOutputException incomplete = IncompleteModelOutputException.findIn(error);
    if (incomplete != null) {
      return switch (incomplete.getReason()) {
        case RECOVERY_NO_PROGRESS -> TaskBlockerCode.NO_PROGRESS_STOPPED.getCode();
        case MAX_TOKENS -> TaskBlockerCode.MODEL_OUTPUT_LIMIT.getCode();
        case REQUEST_TIMEOUT -> TaskBlockerCode.MODEL_REQUEST_TIMEOUT.getCode();
        case MISSING_TERMINAL, TRANSPORT_INTERRUPTED ->
            TaskBlockerCode.MODEL_STREAM_INTERRUPTED.getCode();
        case CONTENT_FILTERED, PROVIDER_INCOMPLETE ->
            TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode();
        case MALFORMED_FUNCTION_CALL, UNEXPECTED_TOOL_CALL ->
            TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode();
      };
    }
    return TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode();
  }

  private static String resolveForcedBlocker(
      EngineRunResult result, DeliveryAssessment assessment) {
    if (result instanceof EngineRunResult.PausedForDecision) {
      return TaskBlockerCode.APPROVAL_REQUIRED.getCode();
    }
    if (result instanceof EngineRunResult.OutcomeUnknown) {
      return TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode();
    }
    if (result instanceof EngineRunResult.Failed failed) {
      return preferCommittedBlocker(assessment, failed.blockerCode());
    }
    if (assessment != null && assessment.isAwaitingDecision()) {
      return TaskBlockerCode.APPROVAL_REQUIRED.getCode();
    }
    return null;
  }

  private static String preferCommittedBlocker(DeliveryAssessment assessment, String code) {
    if (assessment == null || !TaskBlockerCode.isModelFailure(code)) {
      return code;
    }
    if (assessment.isAwaitingDecision()) {
      return TaskBlockerCode.APPROVAL_REQUIRED.getCode();
    }
    if (TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode().equals(assessment.blockerCode())) {
      return assessment.blockerCode();
    }
    return code;
  }

  private static Exception unwrap(Exception error) {
    if (error instanceof CompletionException completion
        && completion.getCause() instanceof Exception cause) {
      return cause;
    }
    return error;
  }

  private static boolean isInterruptedFailure(Throwable error) {
    return ExceptionUtils.getThrowableList(error).stream()
        .limit(16)
        .anyMatch(
            cause ->
                cause instanceof InterruptedException || cause instanceof CancellationException);
  }

  private static List<String> causeTypes(Throwable error) {
    return ExceptionUtils.getThrowableList(error).stream()
        .limit(8)
        .map(cause -> cause.getClass().getSimpleName())
        .toList();
  }

  private static String safeDiagnostic(Exception error) {
    if (error instanceof BusinessException business) {
      return business.getCode().getDesc();
    }
    return error.getClass().getSimpleName();
  }

  private static void safeRun(Runnable action) {
    if (action == null) {
      return;
    }
    try {
      action.run();
    } catch (Exception ignored) {
      /* 流关闭或丢弃失败不阻断后续状态提交。 */
    }
  }
}
