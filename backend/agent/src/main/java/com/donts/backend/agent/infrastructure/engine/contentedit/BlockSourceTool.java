package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactState;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 读取当前账号真实文章中的特殊块或文本附件完整源码。 */
@Component
@RequiredArgsConstructor
public class BlockSourceTool {
  /** 诊断根路径指针。 */
  private static final String POINTER_ROOT = "/";

  /** 目标文档标识参数名。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 目标块标识参数名。 */
  private static final String FIELD_BLOCK_ID = "blockId";

  /** 期望文档修订号参数名。 */
  private static final String FIELD_EXPECTED_REVISION = "expectedRevision";

  /** 分页游标参数名。 */
  private static final String FIELD_CURSOR = "cursor";

  /** 结果状态字段名。 */
  private static final String FIELD_STATUS = "status";

  /** 诊断列表字段名。 */
  private static final String FIELD_ISSUES = "issues";

  /** 下一步动作建议字段名。 */
  private static final String FIELD_NEXT_ACTION = "nextAction";

  /** 允许的入参字段集合。 */
  private static final Set<String> ALLOWED_FIELDS =
      Set.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_EXPECTED_REVISION, FIELD_CURSOR);

  /** 读取当前账号的文章源码。 */
  private final BlockSources sources;

  /** 校验任务归属与执行租约。 */
  private final TaskFence tasks;

  /** 隔离阻塞数据库读取离开事件/Servlet 线程。 */
  private final Scheduler agentBlockingScheduler;

  /** 创建挂入工具箱的只读块源码工具。 */
  public AgentTool tool(RunLease lease, BooleanSupplier active) {
    Map<String, Object> properties =
        Map.of(
            FIELD_DOCUMENT_ID,
            ToolSchemas.string(),
            FIELD_BLOCK_ID,
            ToolSchemas.string(),
            FIELD_EXPECTED_REVISION,
            ToolSchemas.integerMin(1),
            FIELD_CURSOR,
            ToolSchemas.string());
    List<String> required = List.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_EXPECTED_REVISION);
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(ArtifactTool.SOURCE.getCode())
            .description(
                "按文章修订和块 ID 读取源码，按 cursor 续页。回执给出 sourceMaterialId；可局部编辑的文本另有 editableArtifactKind。")
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(properties, required));
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
        return Mono.fromCallable(() -> execute(lease, active, parameter))
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  private ToolResultBlock execute(RunLease lease, BooleanSupplier active, ToolCallParam call) {
    authorize(lease, active);
    Object result;
    boolean invalid = false;
    try {
      Map<String, Object> input = call.getInput();
      if (input == null
          || !ALLOWED_FIELDS.containsAll(input.keySet())
          || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
        throw problem(CandidateIssueCode.INVALID_ARGUMENT, POINTER_ROOT, "字段未知或内联输入超过64KiB。");
      }
      result =
          sources.read(
              lease,
              text(input, FIELD_DOCUMENT_ID, true),
              text(input, FIELD_BLOCK_ID, true),
              positiveNumber(input, FIELD_EXPECTED_REVISION),
              text(input, FIELD_CURSOR, false));
    } catch (ArtifactSourceException failure) {
      result = invalidPayload(List.of(failure.getIssue()), "correct_tool_arguments");
      invalid = true;
    } catch (BusinessException failure) {
      if (!isCorrectableFailure(failure)) {
        throw failure;
      }
      DraftIssue issue =
          new DraftIssue(
              failure.getCode().name(),
              POINTER_ROOT,
              "请读取当前本人文章或作品，再修正身份、修订号与工具参数。",
              null,
              Map.of());
      result = invalidPayload(List.of(issue), "read_current_source_and_correct_arguments");
      invalid = true;
    }
    authorize(lease, active);
    TextBlock reportText = TextBlock.builder().text(JsonUtils.toJson(result)).build();
    ToolResultBlock output = ToolResultBlock.of(List.<ContentBlock>of(reportText));
    if (invalid) {
      output = output.withState(ToolResultState.ERROR);
    }
    return output.withIdAndName(call.getToolUseBlock().getId(), ArtifactTool.SOURCE.getCode());
  }

  private static Map<String, Object> invalidPayload(List<DraftIssue> issues, String nextAction) {
    return Map.of(
        FIELD_STATUS,
        ArtifactState.INVALID.getCode(),
        FIELD_ISSUES,
        issues,
        FIELD_NEXT_ACTION,
        nextAction);
  }

  private static boolean isCorrectableFailure(BusinessException failure) {
    return failure.getCode() == ErrorCode.NOT_FOUND
        || failure.getCode() == ErrorCode.REVISION_CONFLICT
        || failure.getCode() == ErrorCode.INVALID_INPUT;
  }

  private static String text(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (value == null && !required) {
      return null;
    }
    if (!(value instanceof String text) || text.isBlank()) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, POINTER_ROOT + key, "必须为非空字符串。");
    }
    return text;
  }

  private static long positiveNumber(Map<String, Object> input, String key) {
    Object value = input.get(key);
    if (!(value instanceof Integer || value instanceof Long) || ((Number) value).longValue() < 1) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, POINTER_ROOT + key, "必须为正整数。");
    }
    return ((Number) value).longValue();
  }

  static ArtifactSourceException problem(CandidateIssueCode code, String path, String message) {
    return new ArtifactSourceException(
        new DraftIssue(code.getCode(), path, message, null, Map.of()));
  }

  static ArtifactSourceException problem(ArtifactIssueCode code, String path, String message) {
    return new ArtifactSourceException(
        new DraftIssue(code.getCode(), path, message, null, Map.of()));
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
  }
}
