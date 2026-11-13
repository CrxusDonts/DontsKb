package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 作品准备与错误反馈进入同一AgentScope工具循环；正式审批仍只有文档request。
 */
@Component
@RequiredArgsConstructor
public class ArtifactTools {
  /**
   * 固定协议字面量。
   */
  private static final String PROTOCOL_0 = "INVALID_ARGUMENT";

  /**
   * 固定协议字面量。
   */
  private static final String PROTOCOL_1 = "/";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_BLOCK_ID = "blockId";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_EXPECTED_REVISION = "expectedRevision";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_CURSOR = "cursor";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_SOURCE = "source";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_KIND = "kind";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_EXTERNAL_RESOURCES = "externalResources";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_EXPECTED_VERSION = "expectedVersion";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_TYPE = "type";

  /**
   * 固定协议字面量。
   */
  private static final String FIELD_STRING = "string";

  /**
   * 真实作品用例。
   */
  private final DocumentArtifacts artifacts;

  /**
   * 本人当前文章源码。
   */
  private final BlockSources sources;

  /**
   * 材料完整性读取。
   */
  private final MaterialContentReader materials;

  /**
   * 任务归属、预算与fencing。
   */
  private final TaskStore tasks;

  /**
   * JDBC/renderer阻塞工作不占Servlet线程。
   */
  private final Scheduler agentBlockingScheduler;

  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active) {
    Toolkit toolkit = new Toolkit();
    for (ArtifactTool tool : ArtifactTool.values()) {
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(tool.getCode())
              .description(tool.getDesc())
              .readOnly(tool != ArtifactTool.PREPARE)
              .concurrencySafe(false)
              .inputSchema(schema(tool));
      toolkit.registerTool(
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
              return Mono.fromCallable(() -> invoke(lease, active, tool, parameter))
                  .subscribeOn(agentBlockingScheduler);
            }
          });
    }
    return toolkit;
  }

  public void requireSettled(ExecutionLease lease) {
    artifacts.requireSettled(lease);
  }

  private ToolResultBlock invoke(
      ExecutionLease lease, BooleanSupplier active, ArtifactTool tool, ToolCallParam call) {
    authorize(lease, active);
    Object result;
    boolean invalid = false;
    try {
      Map<String, Object> input = call.getInput();
      if (input == null
          || !fields(tool).containsAll(input.keySet())
          || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
        throw problem(PROTOCOL_0, PROTOCOL_1, "字段未知或内联输入超过64KiB。");
      }
      result =
          switch (tool) {
            case SOURCE ->
                sources.read(
                    lease,
                    text(input, FIELD_DOCUMENT_ID, true),
                    text(input, FIELD_BLOCK_ID, true),
                    number(input, FIELD_EXPECTED_REVISION, true),
                    text(input, FIELD_CURSOR, false));
            case INSPECT -> {
              DocumentArtifact artifact =
                  artifacts.inspect(lease, text(input, FIELD_ARTIFACT_ID, true));
              String view = text(input, "view", false);
              if (view != null && !Set.of("summary", FIELD_SOURCE).contains(view)) {
                throw problem(PROTOCOL_0, "/view", "选择summary/source。");
              }
              yield FIELD_SOURCE.equals(view)
                  ? sources.artifact(lease, artifact, text(input, FIELD_CURSOR, false))
                  : ArtifactReport.of(artifact);
            }
            case PREPARE -> prepare(lease, call, input);
          };
      if (result instanceof ArtifactReport report) {
        invalid = !Set.of("ready", "bound").contains(report.status());
      }
    } catch (ArtifactSourceException failure) {
      result =
          Map.of(
              "status",
              "needs_correction",
              "issues",
              List.of(failure.getIssue()),
              "nextAction",
              "correct_tool_arguments");
      invalid = true;
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.NOT_FOUND
          && failure.getCode() != ErrorCode.REVISION_CONFLICT
          && failure.getCode() != ErrorCode.INVALID_INPUT) {
        throw failure;
      }
      result =
          Map.of(
              "status",
              "needs_correction",
              "issues",
              List.of(
                  new DraftIssue(
                      failure.getCode().name(),
                      "/",
                      "请读取当前本人文章或作品，再修正身份、修订号与工具参数。",
                      null,
                      Map.of())),
              "nextAction",
              "read_current_source_and_correct_arguments");
      invalid = true;
    }
    authorize(lease, active);
    ToolResultBlock output = ToolResultBlock.text(JsonUtils.toJson(result));
    if (invalid) {
      output = output.withState(ToolResultState.ERROR);
    }
    return output.withIdAndName(call.getToolUseBlock().getId(), tool.getCode());
  }

  private ArtifactReport prepare(
      ExecutionLease lease, ToolCallParam call, Map<String, Object> input) {

    String kind = text(input, FIELD_KIND, true);
    ArtifactKind format =
        Arrays.stream(ArtifactKind.values())
            .filter(k -> k.getCode().equals(kind))
            .findFirst()
            .orElseThrow(() -> problem(PROTOCOL_0, "/kind", "选择mermaid/drawio/html。"));
    String source = text(input, FIELD_SOURCE, false),
        material = text(input, "sourceMaterialId", false);
    if ((source == null) == (material == null)) {
      throw problem(PROTOCOL_0, "/source", "source与本任务sourceMaterialId恰一项。");
    }
    if (material != null) {
      MaterialContent frozen = tasks.readMaterial(lease.ownerId(), lease.taskId(), material);
      if (frozen.metadata().byteSize() > 5 * 1024 * 1024) {
        throw problem("SOURCE_BUDGET_EXCEEDED", "/sourceMaterialId", "冻结材料超过源码预算。");
      }
      source = materials.content(lease.ownerId(), frozen);
    }
    if (input.containsKey(FIELD_EXTERNAL_RESOURCES)
        && !(input.get(FIELD_EXTERNAL_RESOURCES) instanceof Boolean)) {
      throw problem(PROTOCOL_0, "/externalResources", "必须为boolean。");
    }
    String title = text(input, "title", false);
    if (title != null
        && (title.isBlank()
            || title.codePointCount(0, title.length()) > 200
            || title.codePoints().anyMatch(Character::isISOControl))) {
      throw problem("TITLE_INVALID", "/title", "标题需1–200码点且不含控制符。");
    }
    Integer version = input.containsKey(FIELD_EXPECTED_VERSION) ? version(input) : null;
    ArtifactCommand command =
        ArtifactCommand.builder()
            .kind(format)
            .source(source)
            .externalResources(Boolean.TRUE.equals(input.get(FIELD_EXTERNAL_RESOURCES)))
            .artifactId(text(input, FIELD_ARTIFACT_ID, false))
            .expectedVersion(version)
            .title(title)
            .build();
    return ArtifactReport.of(artifacts.prepare(lease, call.getToolUseBlock().getId(), command));
  }

  private void authorize(ExecutionLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
  }

  private static String text(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (value == null && !required) {
      return null;
    }
    if (!(value instanceof String text) || text.isBlank()) {
      throw problem(PROTOCOL_0, PROTOCOL_1 + key, "必须为非空字符串。");
    }
    return text;
  }

  private static int version(Map<String, Object> input) {
    long value = number(input, FIELD_EXPECTED_VERSION, true);
    if (value > 3) {
      throw problem(PROTOCOL_0, "/expectedVersion", "作品版本必须为1到3。");
    }
    return (int) value;
  }

  private static long number(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (!(value instanceof Integer || value instanceof Long) || ((Number) value).longValue() < 1) {
      throw problem(PROTOCOL_0, PROTOCOL_1 + key, "必须为正整数。");
    }
    return ((Number) value).longValue();
  }

  private static ArtifactSourceException problem(String code, String path, String message) {
    return new ArtifactSourceException(new DraftIssue(code, path, message, null, Map.of()));
  }

  private static Set<String> fields(ArtifactTool tool) {
    return switch (tool) {
      case SOURCE ->
          Set.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_EXPECTED_REVISION, FIELD_CURSOR);
      case INSPECT -> Set.of(FIELD_ARTIFACT_ID, "view", FIELD_CURSOR);
      case PREPARE ->
          Set.of(
              FIELD_KIND,
              FIELD_SOURCE,
              "sourceMaterialId",
              FIELD_EXTERNAL_RESOURCES,
              FIELD_ARTIFACT_ID,
              FIELD_EXPECTED_VERSION,
              "title");
    };
  }

  private static Map<String, Object> schema(ArtifactTool tool) {
    Map<String, Object> properties = new LinkedHashMap<>();
    for (String field : fields(tool)) {
      Object descriptor =
          switch (field) {
            case FIELD_KIND ->
                Map.of(FIELD_TYPE, FIELD_STRING, "enum", List.of("mermaid", "drawio", "html"));
            case FIELD_EXPECTED_REVISION, FIELD_EXPECTED_VERSION ->
                Map.of(FIELD_TYPE, "integer", "minimum", 1);
            case FIELD_EXTERNAL_RESOURCES -> Map.of(FIELD_TYPE, "boolean");
            case FIELD_SOURCE -> Map.of(FIELD_TYPE, FIELD_STRING, "maxLength", 50000);
            default -> Map.of(FIELD_TYPE, FIELD_STRING);
          };
      properties.put(field, descriptor);
    }
    List<String> required =
        switch (tool) {
          case SOURCE -> List.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_EXPECTED_REVISION);
          case INSPECT -> List.of(FIELD_ARTIFACT_ID);
          case PREPARE -> List.of(FIELD_KIND);
        };
    return Map.of(
        FIELD_TYPE,
        "object",
        "properties",
        properties,
        "required",
        required,
        "additionalProperties",
        false);
  }
}
