package com.donts.backend.agent.application.schedule;

import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.schedule.dto.ScheduleChange;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.math.BigDecimal;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 将模型提出的单次或 cron 计划限定到当前租约对应的会话。 */
@Component
@RequiredArgsConstructor
public class ScheduleToolHandler implements ToolHandler<ScheduleToolHandler.Input, Object> {
  /** 只读查询操作。 */
  private static final String LIST = "list";

  /** 新建计划操作。 */
  private static final String CREATE = "create";

  /** 替换完整计划定义。 */
  private static final String EDIT = "edit";

  /** 模型选择的操作名称。 */
  private static final String ACTION = "action";

  /** 当前会话下的计划标识。 */
  private static final String ID = "scheduleId";

  /** 比较并更新时的原始版本。 */
  private static final String VERSION = "expectedVersion";

  /** 单次或周期类型。 */
  private static final String TYPE = "type";

  /** 触发时提交给 Agent 的指令。 */
  private static final String INSTRUCTION = "instruction";

  /** 解释本地日历的时区。 */
  private static final String ZONE = "timeZone";

  /** 单次计划的绝对时刻。 */
  private static final String RUN_AT = "runAt";

  /** 重复计划的五段表达式。 */
  private static final String CRON = "cron";

  /** 模型可见的全部操作。 */
  private static final List<String> ACTIONS =
      List.of(LIST, CREATE, EDIT, "pause", "resume", "cancel");

  /** 仅在创建、编辑时接受的字段。 */
  private static final Set<String> DEFINITION = Set.of(TYPE, INSTRUCTION, ZONE, RUN_AT, CRON);

  /** 模型参数及类型。 */
  private static final Map<String, Object> FIELDS =
      Map.of(
          ACTION,
          ToolSchemas.stringEnum(ACTIONS),
          ID,
          ToolSchemas.described(ToolSchemas.string(), "修改已有计划时取 list 返回的 id"),
          VERSION,
          ToolSchemas.described(ToolSchemas.integerMin(1), "同一计划在 list 中的最新 version"),
          TYPE,
          ToolSchemas.stringEnum(List.of("once", CRON)),
          INSTRUCTION,
          ToolSchemas.described(ToolSchemas.string(), "到点执行的工作，保留届时需要的上下文"),
          ZONE,
          ToolSchemas.described(ToolSchemas.string(), "解释计划时间的 IANA 时区"),
          RUN_AT,
          ToolSchemas.described(ToolSchemas.string(), "仅用于 once，含 UTC 偏移的 ISO 8601 完整时刻"),
          CRON,
          ToolSchemas.described(ToolSchemas.string(), "仅用于 cron，五段依次为分、时、日、月、周"));

  /** 无状态参数解码器。 */
  private static final ScheduleInputSchema SCHEMA = new ScheduleInputSchema();

  /** 受会话及租约约束的计划用例。 */
  private final AgentSchedules schedules;

  /** 为相对日期换算提供当前时刻。 */
  private final Clock clock;

  @Override
  public String name() {
    return AgentToolNames.MANAGE_SCHEDULE;
  }

  @Override
  public String description() {
    return "用户要在未来执行工作或管理当前会话的计划时使用。list 返回计划和当前时间。变更已有计划先 list，新建和编辑均提交完整定义。";
  }

  @Override
  public ToolInputSchema<Input> schema(boolean sandboxEnabled) {
    return SCHEMA;
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.SCHEDULE_MUTATION;
  }

  @Override
  public ToolOutcome<Object> invoke(Input input, ToolCall call) {
    ScheduleChange command = input.command();
    Object result =
        switch (command.action()) {
          case LIST ->
              Map.of(
                  "schedules",
                  schedules.list(call.lease()),
                  "currentTime",
                  clock.instant().toString());
          case CREATE ->
              schedules.create(
                  call.lease(),
                  call.callId(),
                  command.instruction(),
                  command.type(),
                  command.runAt(),
                  command.cron(),
                  command.timeZone());
          default -> schedules.change(call.lease(), call.callId(), input.scheduleId(), command);
        };
    return new ToolOutcome.Succeeded<>(
        result, LIST.equals(command.action()) ? "已读取会话计划" : "已保存计划变更", List.of(), Map.of());
  }

  /**
   * 工具解码后携带的标识及变更内容。
   *
   * @param scheduleId 当前会话中的计划标识，新建和查询时为空
   * @param command 经校验的操作及参数
   */
  public record Input(String scheduleId, ScheduleChange command) {}

  private static final class ScheduleInputSchema implements ToolInputSchema<Input> {
    @Override
    public Map<String, Object> jsonSchema() {
      return ToolSchemas.object(FIELDS, List.of(ACTION));
    }

    @Override
    public Input decode(Map<String, Object> args) {
      if (args == null || !FIELDS.keySet().containsAll(args.keySet())) {
        throw new IllegalArgumentException("计划参数含有未知字段");
      }
      String action = string(args, ACTION);
      if (action == null || !ACTIONS.contains(action)) {
        throw new IllegalArgumentException("请选择有效的计划操作");
      }
      boolean definition = CREATE.equals(action) || EDIT.equals(action);
      boolean changing = !CREATE.equals(action) && !LIST.equals(action);
      String id = string(args, ID);
      Long version = version(args.get(VERSION));
      if ((changing && (id == null || version == null))
          || (!changing && (args.containsKey(ID) || args.containsKey(VERSION)))) {
        throw new IllegalArgumentException("修改计划需要 scheduleId 和 expectedVersion");
      }
      if (!definition && args.keySet().stream().anyMatch(DEFINITION::contains)) {
        throw new IllegalArgumentException("此操作不接受计划定义");
      }
      ScheduleChange command =
          ScheduleChange.builder()
              .action(action)
              .expectedVersion(version)
              .instruction(string(args, INSTRUCTION))
              .type(string(args, TYPE))
              .timeZone(string(args, ZONE))
              .runAt(string(args, RUN_AT))
              .cron(string(args, CRON))
              .build();
      return new Input(id, command);
    }

    private static String string(Map<String, Object> args, String key) {
      Object value = args.get(key);
      if (value == null) {
        return null;
      }
      if (value instanceof String text && !text.isBlank()) {
        return text.strip();
      }
      throw new IllegalArgumentException("无效的计划字段 " + key);
    }

    private static Long version(Object value) {
      if (value == null) {
        return null;
      }
      if (value instanceof Number number) {
        try {
          long parsed = new BigDecimal(number.toString()).longValueExact();
          if (parsed > 0) {
            return parsed;
          }
        } catch (ArithmeticException | NumberFormatException invalid) {
          throw new IllegalArgumentException("expectedVersion 必须是正整数", invalid);
        }
      }
      throw new IllegalArgumentException("expectedVersion 必须是正整数");
    }
  }
}
