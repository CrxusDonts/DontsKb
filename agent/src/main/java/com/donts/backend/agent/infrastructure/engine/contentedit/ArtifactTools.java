package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.artifact.*;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.content.dto.CandidateSettlement;
import com.donts.backend.agent.application.content.dto.InspectionView;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.FencedTaskMaterials;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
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
 * 将作品准备及诊断接入 AgentScope 工具循环；文章仍通过文档工具请求审批。
 */
@Component
@RequiredArgsConstructor
public class ArtifactTools {
  /**
   * 诊断根路径指针。
   */
  private static final String POINTER_ROOT = "/";

  /**
   * 目标文档标识参数名。
   */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /**
   * 目标块标识参数名。
   */
  private static final String FIELD_BLOCK_ID = "blockId";

  /**
   * 期望文档修订号参数名。
   */
  private static final String FIELD_EXPECTED_REVISION = "expectedRevision";

  /**
   * 分页游标参数名。
   */
  private static final String FIELD_CURSOR = "cursor";

  /**
   * 作品标识参数名。
   */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /**
   * 内联源码参数名。
   */
  private static final String FIELD_SOURCE = "source";

  /**
   * 冻结材料引用参数名。
   */
  private static final String FIELD_SOURCE_MATERIAL_ID = "sourceMaterialId";

  /**
   * 作品类型参数名。
   */
  private static final String FIELD_KIND = "kind";

  /**
   * 是否允许声明外部资源的参数名。
   */
  private static final String FIELD_EXTERNAL_RESOURCES = "externalResources";

  /**
   * 作品期望版本参数名。
   */
  private static final String FIELD_EXPECTED_VERSION = "expectedVersion";

  /**
   * 检查视图模式参数名。
   */
  private static final String FIELD_VIEW = "view";

  /**
   * 作品标题参数名。
   */
  private static final String FIELD_TITLE = "title";

  /** 实际渲染图的起始页码。 */
  private static final String FIELD_PAGE = "page";

  /**
   * 已定稿的作品状态编码集合，不作为工具错误返回。
   */
  private static final Set<String> SETTLED_STATUSES =
      Set.of(ArtifactState.READY.getCode(), ArtifactState.BOUND.getCode());

  /**
   * 准备和检查作品。
   */
  private final DocumentArtifacts artifacts;

  /**
   * 读取当前账号的文章源码。
   */
  private final BlockSources sources;

  /**
   * 校验并读取冻结材料。
   */
  private final MaterialContentReader materials;

  /**
   * 校验任务归属、预算和租约。
   */
  private final FencedTaskMaterials tasks;

  /**
   * 将数据库和渲染调用调度到后台，避免阻塞 Servlet 线程。
   */
  private final Scheduler agentBlockingScheduler;

  /** 按可信归属读取实际渲染图，供模型视觉检查。 */
  private final ArtifactVisuals visuals;

  private static String pointer(String field) {
    return POINTER_ROOT + field;
  }

  private static String text(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (value == null && !required) {
      return null;
    }
    if (!(value instanceof String text) || text.isBlank()) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, pointer(key), "必须为非空字符串。");
    }
    return text;
  }

  private static int version(ExecutionLease lease, Map<String, Object> input) {
    long value = number(input, FIELD_EXPECTED_VERSION, true);
    int maximum = lease.policy() != null ? lease.policy().limits().candidateRepairs() + 1 : 3;
    if (value > maximum) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_EXPECTED_VERSION), "作品版本超出当前修正限额。");
    }
    return (int) value;
  }

  private static long number(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (!(value instanceof Integer || value instanceof Long) || ((Number) value).longValue() < 1) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, pointer(key), "必须为正整数。");
    }
    return ((Number) value).longValue();
  }

  private static ArtifactSourceException problem(
      CandidateIssueCode code, String path, String message) {
    return problem(code.getCode(), path, message);
  }

  private static ArtifactSourceException problem(
      ArtifactIssueCode code, String path, String message) {
    return problem(code.getCode(), path, message);
  }

  private static ArtifactSourceException problem(String code, String path, String message) {
    return new ArtifactSourceException(new DraftIssue(code, path, message, null, Map.of()));
  }

  private static Set<String> fields(ArtifactTool tool) {
    return switch (tool) {
      case SOURCE ->
          Set.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_EXPECTED_REVISION, FIELD_CURSOR);
      case INSPECT -> Set.of(FIELD_ARTIFACT_ID, FIELD_VIEW, FIELD_CURSOR, FIELD_PAGE);
      case PREPARE ->
          Set.of(
              FIELD_KIND,
              FIELD_SOURCE,
              FIELD_SOURCE_MATERIAL_ID,
              FIELD_EXTERNAL_RESOURCES,
              FIELD_ARTIFACT_ID,
              FIELD_EXPECTED_VERSION,
              FIELD_TITLE);
    };
  }

  private static Map<String, Object> schema(ArtifactTool tool, Set<String> kinds) {
    Map<String, Object> properties = new LinkedHashMap<>();
    for (String field : fields(tool)) {
      Object descriptor =
          switch (field) {
            case FIELD_KIND -> ToolSchemas.stringEnum(kinds.stream().sorted().toList());
            case FIELD_EXPECTED_REVISION, FIELD_EXPECTED_VERSION, FIELD_PAGE ->
                ToolSchemas.integerMin(1);
            case FIELD_EXTERNAL_RESOURCES -> ToolSchemas.bool();
            case FIELD_SOURCE -> ToolSchemas.stringMax(50000);
            default -> ToolSchemas.string();
          };
      properties.put(field, descriptor);
    }
    List<String> required =
        switch (tool) {
          case SOURCE -> List.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_EXPECTED_REVISION);
          case INSPECT -> List.of(FIELD_ARTIFACT_ID);
          case PREPARE -> List.of(FIELD_KIND);
        };
    return ToolSchemas.object(properties, required);
  }

  public AgentTool executionTool(
      ExecutionLease lease, BooleanSupplier active, Set<String> kinds, ArtifactTool tool) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(tool.getCode())
            .description(tool.getDesc())
            .readOnly(tool != ArtifactTool.PREPARE)
            .concurrencySafe(false)
            .inputSchema(schema(tool, kinds));
    return new ToolBase(definition) {
      @Override
      public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
        return Mono.fromCallable(() -> invoke(lease, active, tool, parameter, kinds))
            .subscribeOn(agentBlockingScheduler);
      }
    };
  }

  public CandidateSettlement settlement(ExecutionLease lease) {
    return artifacts.settlement(lease);
  }

  public void requireSettled(ExecutionLease lease) {
    artifacts.requireSettled(lease);
  }

  private ToolResultBlock invoke(
      ExecutionLease lease,
      BooleanSupplier active,
      ArtifactTool tool,
      ToolCallParam call,
      Set<String> kinds) {
    authorize(lease, active);
    Object result;
    List<ContentBlock> images = List.of();
    boolean invalid = false;
    try {
      Map<String, Object> input = call.getInput();
      if (input == null
          || !fields(tool).containsAll(input.keySet())
          || JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
        throw problem(CandidateIssueCode.INVALID_ARGUMENT, POINTER_ROOT, "字段未知或内联输入超过64KiB。");
      }
      if (tool == ArtifactTool.PREPARE && !kinds.contains(input.get(FIELD_KIND))) {
        throw problem(CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_KIND), "作品类型未获任务授权。");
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
              String rawView = text(input, FIELD_VIEW, false);
              InspectionView requestedView = null;
              if (rawView != null) {
                requestedView =
                    InspectionView.findByCode(rawView)
                        .filter(
                            v ->
                                v == InspectionView.SUMMARY
                                    || v == InspectionView.SOURCE
                                    || v == InspectionView.PREVIEW)
                        .orElseThrow(
                            () ->
                                problem(
                                    CandidateIssueCode.INVALID_ARGUMENT,
                                    pointer(FIELD_VIEW),
                                    "选择summary/source/preview。"));
              }
              yield requestedView == InspectionView.SOURCE
                  ? sources.artifact(lease, artifact, text(input, FIELD_CURSOR, false))
                  : ArtifactReport.of(artifact);
            }
            case PREPARE -> prepare(lease, call, input);
          };
      if (result instanceof ArtifactReport report) {
        invalid = !SETTLED_STATUSES.contains(report.status());
        if (!invalid) {
          images = visualOutput(lease, tool, input, report);
        }
      }
    } catch (ArtifactSourceException failure) {
      result =
          Map.of(
              "status",
              ArtifactState.INVALID.getCode(),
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
              ArtifactState.INVALID.getCode(),
              "issues",
              List.of(
                  new DraftIssue(
                      failure.getCode().name(),
                      POINTER_ROOT,
                      "请读取当前本人文章或作品，再修正身份、修订号与工具参数。",
                      null,
                      Map.of())),
              "nextAction",
              "read_current_source_and_correct_arguments");
      invalid = true;
    }
    authorize(lease, active);
    List<ContentBlock> outputBlocks = new ArrayList<>();
    TextBlock reportText = TextBlock.builder().text(JsonUtils.toJson(result)).build();
    outputBlocks.add(reportText);
    if (!invalid) {
      outputBlocks.addAll(images);
    }
    ToolResultBlock output = ToolResultBlock.of(outputBlocks);
    if (invalid) {
      output = output.withState(ToolResultState.ERROR);
    }
    return output.withIdAndName(call.getToolUseBlock().getId(), tool.getCode());
  }

  private List<ContentBlock> visualOutput(
      ExecutionLease lease, ArtifactTool tool, Map<String, Object> input, ArtifactReport report) {
    if (tool != ArtifactTool.PREPARE && !"preview".equals(input.get(FIELD_VIEW))) {
      return List.of();
    }
    long page = input.containsKey(FIELD_PAGE) ? number(input, FIELD_PAGE, true) : 1;
    if (page > Integer.MAX_VALUE) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, "/page", "页码超出范围。");
    }
    return visuals.images(lease, report, (int) page);
  }

  private ArtifactReport prepare(
      ExecutionLease lease, ToolCallParam call, Map<String, Object> input) {
    String kind = text(input, FIELD_KIND, true);
    ArtifactKind format =
        ArtifactKind.findByCode(kind)
            .orElseThrow(
                () ->
                    problem(
                        CandidateIssueCode.INVALID_ARGUMENT,
                        pointer(FIELD_KIND),
                        "选择mermaid/drawio/html。"));
    String source = text(input, FIELD_SOURCE, false);
    String material = text(input, FIELD_SOURCE_MATERIAL_ID, false);
    if ((source == null) == (material == null)) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT,
          pointer(FIELD_SOURCE),
          "source与本任务sourceMaterialId恰一项。");
    }
    if (material != null) {
      MaterialContent frozen = tasks.readMaterial(lease.ownerId(), lease.taskId(), material);
      if (frozen.metadata().byteSize() > 5 * 1024 * 1024) {
        throw problem(
            ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED,
            pointer(FIELD_SOURCE_MATERIAL_ID),
            "冻结材料超过源码预算。");
      }
      source = materials.content(lease.ownerId(), frozen);
    }
    if (input.containsKey(FIELD_EXTERNAL_RESOURCES)
        && !(input.get(FIELD_EXTERNAL_RESOURCES) instanceof Boolean)) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_EXTERNAL_RESOURCES), "必须为boolean。");
    }
    String title = text(input, FIELD_TITLE, false);
    if (title != null
        && (title.isBlank()
            || title.codePointCount(0, title.length()) > 200
            || title.codePoints().anyMatch(Character::isISOControl))) {
      throw problem(CandidateIssueCode.TITLE_INVALID, pointer(FIELD_TITLE), "标题需1–200码点且不含控制符。");
    }
    Integer version = input.containsKey(FIELD_EXPECTED_VERSION) ? version(lease, input) : null;
    ArtifactCommand command =
        ArtifactCommand.builder()
            .kind(format)
            .source(source)
            .externalResources(Boolean.TRUE.equals(input.get(FIELD_EXTERNAL_RESOURCES)))
            .artifactId(text(input, FIELD_ARTIFACT_ID, false))
            .expectedVersion(version)
            .title(title)
            .build();
    return ArtifactReport.of(artifacts.prepareV2(lease, call.getToolUseBlock().getId(), command));
  }

  private void authorize(ExecutionLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
  }
}
