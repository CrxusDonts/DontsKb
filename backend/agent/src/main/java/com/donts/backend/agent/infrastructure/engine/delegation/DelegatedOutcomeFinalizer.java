package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.infrastructure.engine.delegation.ActiveDelegatedRunRegistry.ActiveRunHandle;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegatedFailureClassifier.ClassifiedFailure;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ToolResultBlock;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;

/**
 * 负责派生子任务的终态裁决、超长全文外置引用持久化、单停冲突化解及工具结果打包。
 */
@Slf4j
@RequiredArgsConstructor
final class DelegatedOutcomeFinalizer {
  /**
   * 成功终态编码。
   */
  static final String SUCCEEDED = "succeeded";

  /**
   * 失败终态编码。
   */
  static final String FAILED = "failed";

  /**
   * 取消终态编码。
   */
  static final String CANCELLED = "cancelled";

  /**
   * 运行中状态编码。
   */
  static final String RUNNING = "running";

  /**
   * 回传父模型与摘要展示的字符上限；超出后存入 ExecutionResults 并附 fullResultRef。
   */
  private static final int MAX_SUMMARY = 4000;

  /**
   * 用户手动单停时的默认提示文案。
   */
  private static final String USER_CANCELLED_MESSAGE = "已由用户手动停止该子任务。";

  /**
   * 子任务终态与历史记录存储端口。
   */
  private final DelegatedTaskStore tasks;

  /**
   * 超长子任务产出的完整正文持久化入口。
   */
  private final ExecutionResults executionResults;

  /**
   * 确保子任务仍归属当前活跃父运行租约。
   */
  private final TaskFence fence;

  /**
   * 将已有终态视图映射为回传给父模型的单条结果，截断时按需补查完整正文引用。
   *
   * @param lease 当前父运行租约
   * @param view 子任务持久视图
   * @return 面向父模型的结构化结果条目
   */
  DelegatedToolResultItem toReplayedItem(RunLease lease, DelegatedTaskView view) {
    String ref = view.truncated() ? tasks.fullResultRef(lease, view.id()).orElse(null) : null;
    return DelegatedToolResultItem.from(view, ref);
  }

  /**
   * 在事件流正常收束后核对取消、预算、轮次上限与空答复并持久化终态。
   *
   * @param invocation 父调用上下文
   * @param item 子任务初始运行视图
   * @param handle 进程内取消句柄
   * @param tracker 本次子流追踪器
   * @param startedNanos 子任务起始纳秒时刻
   * @param flushThinking 终态前刷盘剩余思考块的回调
   * @return 回传父模型的单条结构化结果
   */
  DelegatedToolResultItem completeNormally(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      long startedNanos,
      Runnable flushThinking) {
    long durationMs = DelegatedAssignmentCodec.elapsedMillis(startedNanos);
    flushThinking.run();
    if (handle.isCancelled()) {
      log.warn(
          "派生子任务已被用户手动停止：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.CANCELLED_BY_USER.getCode(),
          durationMs);
      return resolveUserCancelled(invocation, item);
    }
    DelegatedAssignmentCodec.ensureActive(fence, invocation);
    if (tracker.isBudgetExhausted()) {
      String message = "父任务本轮可用预算已耗尽，子任务提前停止。";
      log.warn(
          "派生子任务因预算耗尽终止：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.BUDGET_EXHAUSTED.getCode(),
          durationMs);
      return finishFailed(
          invocation,
          item,
          handle,
          DelegatedErrorCode.BUDGET_EXHAUSTED,
          message,
          "budget_exhausted: tool_budget_exhausted",
          durationMs);
    }
    if (tracker.isExceededMaxIters()) {
      String message =
          "子任务已达到最大 " + DelegatedAssignmentCodec.CHILD_ITERATIONS + " 轮迭代上限，仍未收敛出最终结论。";
      log.warn(
          "派生子任务达到最大迭代轮次：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.MAX_ITERATIONS.getCode(),
          durationMs);
      return finishFailed(
          invocation,
          item,
          handle,
          DelegatedErrorCode.MAX_ITERATIONS,
          message,
          "max_iterations: limit=" + DelegatedAssignmentCodec.CHILD_ITERATIONS,
          durationMs);
    }
    String rawText = tracker.finalText();
    if (StringUtils.isBlank(rawText) || "(No response)".equals(rawText.strip())) {
      String message = "子任务执行结束但未产出有效正文结果。";
      log.warn(
          "派生子任务未产出有效结果：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.EMPTY_RESULT.getCode(),
          durationMs);
      return finishFailed(
          invocation,
          item,
          handle,
          DelegatedErrorCode.EMPTY_RESULT,
          message,
          "empty_result: blank_final_output",
          durationMs);
    }
    return finishSucceeded(invocation, item, handle, rawText.strip(), durationMs);
  }

  /**
   * 归类并持久化子任务运行期异常；若属父租约失效或会话过期则继续向上穿透。
   *
   * @param invocation 父调用上下文
   * @param item 子任务初始运行视图
   * @param handle 进程内取消句柄
   * @param tracker 本次子流追踪器
   * @param startedNanos 子任务起始纳秒时刻
   * @param error 捕获到的异常
   * @param flushThinking 落库前刷盘思考块的回调
   * @return 回传父模型的单条失败或取消结果
   */
  DelegatedToolResultItem handleFailure(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      DelegatedStreamTracker tracker,
      long startedNanos,
      Throwable error,
      Runnable flushThinking) {
    long durationMs = DelegatedAssignmentCodec.elapsedMillis(startedNanos);
    if (handle.isCancelled()) {
      log.warn(
          "派生子任务在运行中被用户单停：taskId={}, childId={}, errorCode={}, durationMs={}",
          invocation.lease().taskId(),
          item.id(),
          DelegatedErrorCode.CANCELLED_BY_USER.getCode(),
          durationMs);
      return resolveUserCancelled(invocation, item);
    }
    DelegatedAssignmentCodec.ensureActive(fence, invocation);
    if (isLeaseOrSessionLost(error)) {
      throw (RuntimeException) error;
    }
    flushThinking.run();
    ClassifiedFailure classified =
        DelegatedFailureClassifier.classify(error, tracker.isBudgetExhausted());
    log.warn(
        "派生子任务执行失败：taskId={}, childId={}, errorCode={}, durationMs={}",
        invocation.lease().taskId(),
        item.id(),
        classified.code().getCode(),
        durationMs,
        error);
    return finishFailed(
        invocation,
        item,
        handle,
        classified.code(),
        classified.userMessage(),
        classified.diagnostic(),
        durationMs);
  }

  /**
   * 将整批子任务结果序列化为 {@code delegate_tasks} 的 {@link ToolResultBlock}。
   *
   * @param callId 工具调用标识
   * @param items 按输入顺序排列的子任务结果列表
   * @return 工具回执块
   */
  static ToolResultBlock toolResult(String callId, List<DelegatedToolResultItem> items) {
    return ToolResultBlock.text(JsonUtils.toJson(items))
        .withIdAndName(callId, AgentToolNames.DELEGATE_TASKS);
  }

  /**
   * 判断异常是否属于父租约失效或登录态失效（需终止整批执行而非转为子任务失败）。
   *
   * @param error 待检查异常
   * @return 属于租约或鉴权失活返回 {@code true}
   */
  static boolean isLeaseOrSessionLost(Throwable error) {
    return error instanceof BusinessException business
        && (business.getCode() == ErrorCode.AGENT_LEASE_LOST
            || business.getCode() == ErrorCode.UNAUTHENTICATED);
  }

  private DelegatedToolResultItem finishSucceeded(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      String fullText,
      long durationMs) {
    int fullChars = fullText.codePointCount(0, fullText.length());
    boolean truncated = fullChars > MAX_SUMMARY;
    String summary =
        truncated ? fullText.substring(0, fullText.offsetByCodePoints(0, MAX_SUMMARY)) : fullText;
    String fullResultRef =
        truncated ? storeFullOutput(invocation.lease(), item.id(), fullText) : null;
    DelegatedTaskOutcome outcome =
        DelegatedTaskOutcome.builder()
            .status(SUCCEEDED)
            .summary(summary)
            .truncated(truncated)
            .fullResultRef(fullResultRef)
            .fullResultChars(fullChars)
            .durationMs(durationMs)
            .build();
    DelegatedTaskView saved = finishSafely(invocation, item, handle, outcome);
    String returnedRef = SUCCEEDED.equals(saved.status()) ? fullResultRef : null;
    return DelegatedToolResultItem.from(saved, returnedRef);
  }

  private DelegatedToolResultItem finishFailed(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      DelegatedErrorCode code,
      String userMessage,
      String diagnostic,
      long durationMs) {
    DelegatedTaskOutcome outcome =
        DelegatedTaskOutcome.builder()
            .status(FAILED)
            .summary(userMessage)
            .errorCode(code.getCode())
            .errorMessage(userMessage)
            .errorDiagnostic(diagnostic)
            .truncated(false)
            .fullResultRef(null)
            .fullResultChars(null)
            .durationMs(durationMs)
            .build();
    DelegatedTaskView saved = finishSafely(invocation, item, handle, outcome);
    return DelegatedToolResultItem.from(saved, null);
  }

  private DelegatedTaskView finishSafely(
      DelegatedInvocation invocation,
      DelegatedTaskView item,
      ActiveRunHandle handle,
      DelegatedTaskOutcome outcome) {
    DelegatedAssignmentCodec.ensureActive(fence, invocation);
    try {
      return tasks.finish(invocation.lease(), item.id(), outcome);
    } catch (BusinessException conflict) {
      if (conflict.getCode() == ErrorCode.OPERATION_CONFLICT) {
        Optional<DelegatedTaskView> current = tasks.findCurrent(invocation.lease(), item.id());
        if (current.isPresent()
            && CANCELLED.equals(current.get().status())
            && (handle.isCancelled()
                || DelegatedErrorCode.CANCELLED_BY_USER
                    .getCode()
                    .equals(current.get().errorCode()))) {
          return current.get();
        }
      }
      throw conflict;
    }
  }

  private DelegatedToolResultItem resolveUserCancelled(
      DelegatedInvocation invocation, DelegatedTaskView item) {
    DelegatedTaskView view =
        tasks
            .findCurrent(invocation.lease(), item.id())
            .orElseGet(
                () -> {
                  DelegatedTaskView fallback =
                      item.toBuilder()
                          .status(CANCELLED)
                          .currentActivity(null)
                          .errorCode(DelegatedErrorCode.CANCELLED_BY_USER.getCode())
                          .errorMessage(USER_CANCELLED_MESSAGE)
                          .summary(USER_CANCELLED_MESSAGE)
                          .build();
                  return fallback;
                });
    return DelegatedToolResultItem.from(view, null);
  }

  private String storeFullOutput(RunLease lease, String childId, String fullText) {
    if (executionResults == null) {
      return null;
    }
    try {
      return executionResults.store(lease, "delegated:" + childId, fullText);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.DEPENDENCY_UNAVAILABLE
          || failure.getCode() == ErrorCode.PAYLOAD_TOO_LARGE) {
        log.warn(
            "保存超长子任务全文至 ExecutionResults 受阻，将仅保留前 4000 字摘要：taskId={}, childId={}, code={}",
            lease.taskId(),
            childId,
            failure.getCode().getCode());
        return null;
      }
      throw failure;
    }
  }
}
