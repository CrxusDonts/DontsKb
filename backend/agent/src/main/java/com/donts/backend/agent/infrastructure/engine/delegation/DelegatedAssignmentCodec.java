package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 委派子任务的输入解码、JSON Schema 定义与超时边界规划协作者。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class DelegatedAssignmentCodec {
  /**
   * 父模型传入的子任务数组字段名。
   */
  static final String ASSIGNMENTS = "assignments";

  /**
   * 单项分工的独立目标字段名。
   */
  static final String GOAL = "goal";

  /**
   * 用户和父模型显式传递的背景材料字段名。
   */
  static final String CONTEXT = "context";

  /**
   * 子 Agent 可选角色短标签字段名。
   */
  static final String ROLE = "role";

  /**
   * 单次调用最多并行委派三个独立子项。
   */
  static final int LIMIT = 3;

  /**
   * 子任务目标字符上限。
   */
  static final int MAX_GOAL = 2000;

  /**
   * 子任务可选背景材料字符上限。
   */
  static final int MAX_CONTEXT = 12000;

  /**
   * 子任务可选角色短标签字符上限。
   */
  static final int MAX_ROLE = 40;

  /**
   * 子任务独立 ReAct 循环最大迭代轮次。
   */
  static final int CHILD_ITERATIONS = 12;

  /**
   * 允许在父能力快照交集内开放给子 Agent 的只读、零审批工具白名单（仅 search / read_doc / read_ref）。
   */
  static final List<String> ALLOWED_READ_TOOLS =
      List.of(AgentToolNames.SEARCH, AgentToolNames.READ_DOC, AgentToolNames.READ_REF);

  /**
   * 子任务动态超时下限（秒）。
   */
  private static final long MIN_CHILD_TIMEOUT_SECONDS = 300L;

  /**
   * 子任务动态超时封顶上限（秒）。
   */
  private static final long MAX_CHILD_TIMEOUT_SECONDS = 600L;

  /**
   * 允许传入分工对象的键集合。
   */
  private static final Set<String> ASSIGNMENT_KEYS = Set.of(GOAL, CONTEXT, ROLE);

  /**
   * 构造 {@code delegate_tasks} 工具的严格 JSON Schema。
   *
   * @return 委派工具入参 Schema 映射
   */
  static Map<String, Object> buildInputSchema() {
    Map<String, Object> item =
        ToolSchemas.object(
            Map.of(
                GOAL,
                ToolSchemas.described(ToolSchemas.stringRange(1, MAX_GOAL), "独立目标和期望回传的依据或草稿"),
                ROLE,
                ToolSchemas.described(
                    ToolSchemas.stringRange(1, MAX_ROLE), "可选子 Agent 角色短标签（如 知识调研、协议对照、内容审阅）"),
                CONTEXT,
                ToolSchemas.described(ToolSchemas.stringMax(MAX_CONTEXT), "为完成该目标所需的背景材料")),
            List.of(GOAL));
    return ToolSchemas.object(
        Map.of(ASSIGNMENTS, ToolSchemas.arrayRange(item, 1, LIMIT)), List.of(ASSIGNMENTS));
  }

  /**
   * 校验并解码父模型传入的委派任务数组。
   *
   * @param input 原始工具入参映射
   * @return 规范化后的委派分工列表
   */
  static List<DelegatedAssignment> decode(Map<String, Object> input) {
    if (input == null
        || !input.keySet().equals(Set.of(ASSIGNMENTS))
        || !(input.get(ASSIGNMENTS) instanceof List<?> items)
        || items.isEmpty()
        || items.size() > LIMIT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return items.stream().map(DelegatedAssignmentCodec::decodeAssignment).toList();
  }

  private static DelegatedAssignment decodeAssignment(Object item) {
    if (!(item instanceof Map<?, ?> map)
        || !ASSIGNMENT_KEYS.containsAll(map.keySet())
        || !(map.get(GOAL) instanceof String goal)
        || StringUtils.isBlank(goal)
        || goal.codePointCount(0, goal.length()) > MAX_GOAL) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object rawContext = map.get(CONTEXT);
    if (rawContext != null
        && (!(rawContext instanceof String context)
            || context.codePointCount(0, context.length()) > MAX_CONTEXT)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Object rawRole = map.get(ROLE);
    if (rawRole != null
        && (!(rawRole instanceof String role)
            || StringUtils.isBlank(role)
            || role.codePointCount(0, role.length()) > MAX_ROLE)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalizedContext = rawContext == null ? null : ((String) rawContext).strip();
    String normalizedRole = rawRole == null ? null : ((String) rawRole).strip();
    return new DelegatedAssignment(goal.strip(), normalizedContext, normalizedRole);
  }

  /**
   * 校验父运行仍未取消、未超截止时刻且持有活跃租约。
   *
   * @param fence 租约围栏端口
   * @param invocation 当前父调用上下文
   */
  static void ensureActive(TaskFence fence, DelegatedInvocation invocation) {
    RunControl control = invocation.control();
    if (!control.keepRunning() || expired(control)) {
      throw new CancellationException();
    }
    fence.assertActive(invocation.lease());
  }

  /**
   * 计算单次子模型请求的有效超时上限，不超过父任务剩余预算时间与子任务总超时。
   *
   * @param budgets 预算存储端口
   * @param invocation 父调用上下文
   * @param childTimeout 子任务总超时上限
   * @return 单次模型请求超时时间
   */
  static Duration resolveRequestDeadline(
      TaskBudgetStore budgets, DelegatedInvocation invocation, Duration childTimeout) {
    ModelExecutionOptions options = invocation.modelOptions();
    Duration configured = Duration.ofSeconds(options.requestTimeoutSeconds());
    ExecutionBudgetRemaining remaining = budgets.remaining(invocation.lease());
    if (remaining != null && remaining.activeMillis() >= ModelExecutionOptions.MIN_ACTIVE_MILLIS) {
      configured = options.requestDeadline(remaining.activeMillis());
    } else if (remaining != null && remaining.activeMillis() > 0) {
      configured = Duration.ofMillis(remaining.activeMillis());
    }
    return configured.compareTo(childTimeout) < 0 ? configured : childTimeout;
  }

  /**
   * 按模型超时配置与父运行截止时刻计算子任务动态总超时（区间 [300s, 600s]）。
   *
   * @param control 父运行取消与截止控制
   * @param modelOptions 当前模型执行选项
   * @return 子任务总超时时间
   */
  static Duration timeout(RunControl control, ModelExecutionOptions modelOptions) {
    ModelExecutionOptions options =
        Objects.requireNonNullElse(modelOptions, ModelExecutionOptions.defaults());
    long desiredSeconds =
        Math.clamp(
            options.requestTimeoutSeconds() * 2L,
            MIN_CHILD_TIMEOUT_SECONDS,
            MAX_CHILD_TIMEOUT_SECONDS);
    Duration desired = Duration.ofSeconds(desiredSeconds);
    Instant deadline = control == null ? null : control.deadline();
    if (deadline == null) {
      return desired;
    }
    Duration remaining = Duration.between(Instant.now(), deadline);
    if (remaining.isZero() || remaining.isNegative()) {
      return Duration.ofMillis(1);
    }
    return remaining.compareTo(desired) < 0 ? remaining : desired;
  }

  /**
   * 计算自起始纳秒时刻以来的非负毫秒耗时。
   *
   * @param startedNanos 起始 {@link System#nanoTime()} 时刻
   * @return 耗时毫秒数（下界为 0）
   */
  static long elapsedMillis(long startedNanos) {
    return Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos));
  }

  private static boolean expired(RunControl control) {
    Instant deadline = control.deadline();
    return deadline != null && !deadline.isAfter(Instant.now());
  }
}
