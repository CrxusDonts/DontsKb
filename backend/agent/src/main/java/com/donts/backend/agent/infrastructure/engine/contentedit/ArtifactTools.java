package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.ArtifactSourceEdits;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactCommand;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactOrigin;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactReport;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactState;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.content.dto.InspectionView;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 统一的作品准备、修正、视觉/源码检查及放弃工具；文章仍通过文档工具请求审批。 */
@Component
@RequiredArgsConstructor
public class ArtifactTools {
  /** 诊断根路径指针。 */
  private static final String POINTER_ROOT = "/";

  /** 作品引用诊断路径。 */
  private static final String ARTIFACT_REF_PATH = "/artifactRef";

  /** 协议字段 artifactRef。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** 引用类别：作品。 */
  private static final String ARTIFACT_KIND = "artifact";

  /** 协议字段 artifactId。 */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /** 协议字段 artifactVersion。 */
  private static final String FIELD_ARTIFACT_VERSION = "artifactVersion";

  /** 协议字段 sourceHash。 */
  private static final String FIELD_SOURCE_HASH = "sourceHash";

  /** 协议字段 kind。 */
  private static final String FIELD_KIND = "kind";

  /** 协议字段 source。 */
  private static final String FIELD_SOURCE = "source";

  /** 协议字段 sourceMaterialId。 */
  private static final String FIELD_SOURCE_MATERIAL_ID = "sourceMaterialId";

  /** 批量替换字段。 */
  private static final String FIELD_EDITS = "edits";

  /** 原件中待替换的精确片段。 */
  private static final String FIELD_OLD_TEXT = "oldText";

  /** 替换文本，空字符串表示删除。 */
  private static final String FIELD_NEW_TEXT = "newText";

  /** 协议字段 sandboxPath（从沙箱工作区直接读取源码或图片）。 */
  private static final String FIELD_SANDBOX_PATH = "sandboxPath";

  /** 协议字段 alt（图片作品替代文本）。 */
  private static final String FIELD_ALT = "alt";

  /** 协议字段 externalResources。 */
  private static final String FIELD_EXTERNAL_RESOURCES = "externalResources";

  /** 协议字段 expectedVersion。 */
  private static final String FIELD_EXPECTED_VERSION = "expectedVersion";

  /** 协议字段 view。 */
  private static final String FIELD_VIEW = "view";

  /** 协议字段 title。 */
  private static final String FIELD_TITLE = "title";

  /** 协议字段 cursor。 */
  private static final String FIELD_CURSOR = "cursor";

  /** 协议字段 page。 */
  private static final String FIELD_PAGE = "page";

  /** 协议字段 reason。 */
  private static final String FIELD_REASON = "reason";

  /** 协议字段 status。 */
  private static final String FIELD_STATUS = "status";

  /** 协议字段 issues。 */
  private static final String FIELD_ISSUES = "issues";

  /** 协议字段 code。 */
  private static final String FIELD_CODE = "code";

  /** 协议字段 path。 */
  private static final String FIELD_PATH = "path";

  /** 协议字段 repairAttemptsRemaining。 */
  private static final String FIELD_REPAIR_ATTEMPTS = "repairAttemptsRemaining";

  /** 需要修正的状态编码。 */
  private static final String NEEDS_CORRECTION = "needs_correction";

  /** 参数不合法诊断码。 */
  private static final String INVALID_ARGUMENT = "invalid_argument";

  /** 调用冲突诊断码。 */
  private static final String CALL_CONFLICT = "call_conflict";

  /** 作品视图：摘要。 */
  private static final String VIEW_SUMMARY = "summary";

  /** 作品视图：预览图。 */
  private static final String VIEW_PREVIEW = "preview";

  /** Mermaid 作品类型编码。 */
  private static final String KIND_MERMAID = "mermaid";

  /** 已定稿的作品状态编码集合，不作为工具错误返回。 */
  private static final Set<String> SETTLED_STATUSES =
      Set.of(ArtifactState.READY.getCode(), ArtifactState.BOUND.getCode());

  /** 允许的检查视图枚举。 */
  private static final Set<InspectionView> INSPECT_VIEWS =
      Set.of(InspectionView.SUMMARY, InspectionView.SOURCE, InspectionView.PREVIEW);

  /** 允许放弃操作的入参字段。 */
  private static final Set<String> DISCARD_FIELDS = Set.of(FIELD_ARTIFACT_REF, FIELD_REASON);

  /** 文章特殊块与文本附件源码读取工具。 */
  private final BlockSourceTool blockSourceTool;

  /** 准备和检查作品。 */
  private final DocumentArtifacts artifacts;

  /** 读取当前账号的附加材料内容。 */
  private final BlockSources sources;

  /** 校验并读取冻结材料。 */
  private final MaterialContentReader materials;

  /** 校验任务归属与租约围栏。 */
  private final TaskFence fence;

  /** 读取当前任务已冻结的材料内容。 */
  private final TaskMaterialStore materialStore;

  /** 将数据库和渲染调用调度到后台，避免阻塞 Servlet 线程。 */
  private final Scheduler agentBlockingScheduler;

  /** 按可信归属读取实际渲染图，供模型视觉检查。 */
  private final ArtifactVisuals visuals;

  /** 不透明模型引用签发与解析。 */
  private final ModelReferences references;

  /** 修正无进展收敛追踪。 */
  private final CorrectionProgress progress;

  /** 原始输入的持久幂等账本。 */
  private final ModelToolCalls calls;

  /** 装配作品准备、修正、检查、放弃及源码读取工具箱。 */
  public Toolkit toolkit(RunLease lease, BooleanSupplier active, Set<String> kinds) {
    return toolkit(lease, active, kinds, null);
  }

  /** 装配支持从当前沙箱工作区直接读取图片/HTML/图源的作品工具箱。 */
  public Toolkit toolkit(
      RunLease lease, BooleanSupplier active, Set<String> kinds, ManagedSandbox sandbox) {
    Toolkit toolkit = new Toolkit();
    toolkit.registerAgentTool(blockSourceTool.tool(lease, active));
    Map<String, Object> create = createSchemaFields(kinds, sandbox != null);
    registerRefTool(
        toolkit,
        lease,
        active,
        kinds,
        sandbox,
        AgentToolNames.PREPARE_DOCUMENT_ARTIFACT,
        create,
        List.of(FIELD_KIND));
    Map<String, Object> revise = new LinkedHashMap<>(create);
    revise.remove(FIELD_KIND);
    revise.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    registerRefTool(
        toolkit,
        lease,
        active,
        kinds,
        sandbox,
        AgentToolNames.REVISE_DOCUMENT_ARTIFACT,
        revise,
        List.of(FIELD_ARTIFACT_REF));
    Map<String, Object> view = inspectSchemaFields();
    registerRefTool(
        toolkit,
        lease,
        active,
        kinds,
        sandbox,
        AgentToolNames.INSPECT_DOCUMENT_ARTIFACT,
        view,
        List.of(FIELD_ARTIFACT_REF));
    registerDiscardTool(toolkit, lease, active);
    return toolkit;
  }

  /** 校验当前任务下全部作品均已妥善结算。 */
  public void requireSettled(RunLease lease) {
    artifacts.requireSettled(lease);
  }

  private static Map<String, Object> createSchemaFields(Set<String> kinds, boolean hasSandbox) {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(FIELD_KIND, ToolSchemas.stringEnum(kinds.stream().sorted().toList()));
    fields.put(FIELD_SOURCE, ToolSchemas.stringMax(50000));
    fields.put(FIELD_SOURCE_MATERIAL_ID, ToolSchemas.string());
    Map<String, Object> editSchema =
        ToolSchemas.object(
            Map.of(
                FIELD_OLD_TEXT, ToolSchemas.stringRange(1, 50000),
                FIELD_NEW_TEXT, ToolSchemas.stringMax(50000)),
            List.of(FIELD_OLD_TEXT, FIELD_NEW_TEXT));
    fields.put(FIELD_EDITS, ToolSchemas.arrayRange(editSchema, 1, ArtifactSourceEdits.MAX_EDITS));
    if (hasSandbox) {
      fields.put(FIELD_SANDBOX_PATH, ToolSchemas.string());
      fields.put(FIELD_ALT, ToolSchemas.string());
    }
    fields.put(FIELD_EXTERNAL_RESOURCES, ToolSchemas.bool());
    fields.put(FIELD_TITLE, ToolSchemas.string());
    return fields;
  }

  private static Map<String, Object> inspectSchemaFields() {
    Map<String, Object> fields = new LinkedHashMap<>();
    fields.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    fields.put(
        FIELD_VIEW, ToolSchemas.stringEnum(List.of(VIEW_SUMMARY, FIELD_SOURCE, VIEW_PREVIEW)));
    fields.put(FIELD_CURSOR, ToolSchemas.string());
    fields.put(FIELD_PAGE, ToolSchemas.integerMin(1));
    return fields;
  }

  private void registerRefTool(
      Toolkit toolkit,
      RunLease lease,
      BooleanSupplier active,
      Set<String> kinds,
      ManagedSandbox sandbox,
      String name,
      Map<String, Object> fields,
      List<String> required) {
    String description =
        switch (name) {
          case AgentToolNames.PREPARE_DOCUMENT_ARTIFACT ->
              "准备一份文章作品。局部修改传 sourceMaterialId 和 edits，kind 取 read_block_source 返回的 editableArtifactKind；同一原件的多个 oldText 须唯一且不重叠，newText 可为空。新建或整份重写文本作品才传完整 source。";
          case AgentToolNames.REVISE_DOCUMENT_ARTIFACT ->
              "修正同一份候选作品。传精确版本的 artifactRef；局部修改文本源码用 edits，整份重写才传 source。";
          default -> "按当前任务的精确作品引用 artifactRef 检查受控文档作品的摘要、源码或渲染预览。";
        };
    if (fields.containsKey(FIELD_SANDBOX_PATH)) {
      description += " 从已有工作区文件取源用 sandboxPath。";
      if (kinds.contains(ArtifactKind.IMAGE.getCode())) {
        description += " 位图仅接受此路径。";
      }
    }
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(name)
            .description(description)
            .readOnly(name.startsWith("inspect"))
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(fields, required));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(
                    () -> runRefTool(lease, active, kinds, sandbox, name, fields.keySet(), call))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerDiscardTool(Toolkit toolkit, RunLease lease, BooleanSupplier active) {
    ToolBase.Builder discard =
        ToolBase.builder()
            .name(AgentToolNames.DISCARD_DOCUMENT_ARTIFACT)
            .description("显式放弃未绑定且无未知上传的作品，保留历史与资产。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        FIELD_ARTIFACT_REF,
                        ToolSchemas.string(),
                        FIELD_REASON,
                        ToolSchemas.string()),
                    List.of(FIELD_ARTIFACT_REF, FIELD_REASON)));
    toolkit.registerTool(
        new ToolBase(discard) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> discard(lease, active, call))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private ToolResultBlock runRefTool(
      RunLease lease,
      BooleanSupplier active,
      Set<String> kinds,
      ManagedSandbox sandbox,
      String name,
      Set<String> allowedFields,
      ToolCallParam call) {
    authorize(lease, active);
    ToolResultBlock claimError = claimIfMutation(lease, name, call);
    if (claimError != null) {
      return claimError;
    }
    Map<String, Object> input = call.getInput();
    ToolResultBlock inputError = validateFields(call, input, allowedFields);
    if (inputError != null) {
      return inputError;
    }
    Map<String, Object> translated = new LinkedHashMap<>(input);
    if (!AgentToolNames.PREPARE_DOCUMENT_ARTIFACT.equals(name)) {
      ToolResultBlock refError = resolveArtifactReference(lease, name, call, translated);
      if (refError != null) {
        return refError;
      }
    }
    ArtifactTool action =
        AgentToolNames.INSPECT_DOCUMENT_ARTIFACT.equals(name)
            ? ArtifactTool.INSPECT
            : ArtifactTool.PREPARE;
    ToolResultBlock raw = executeAction(lease, active, sandbox, action, call, translated, kinds);
    return translate(lease, call, raw);
  }

  private ToolResultBlock claimIfMutation(RunLease lease, String name, ToolCallParam call) {
    if (AgentToolNames.INSPECT_DOCUMENT_ARTIFACT.equals(name)) {
      return null;
    }
    try {
      calls.claim(lease, call.getToolUseBlock().getId(), name, call.getInput());
      return null;
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
        throw failure;
      }
      return error(call, CALL_CONFLICT, POINTER_ROOT);
    }
  }

  private ToolResultBlock validateFields(
      ToolCallParam call, Map<String, Object> input, Set<String> allowedFields) {
    if (input == null) {
      return error(call, INVALID_ARGUMENT, POINTER_ROOT);
    }
    for (String key : input.keySet()) {
      if (!allowedFields.contains(key)) {
        return error(call, "unexpected_field", POINTER_ROOT + key);
      }
    }
    return null;
  }

  private ToolResultBlock resolveArtifactReference(
      RunLease lease, String name, ToolCallParam call, Map<String, Object> translated) {
    if (!(translated.remove(FIELD_ARTIFACT_REF) instanceof String ref) || ref.isBlank()) {
      return error(call, INVALID_ARGUMENT, ARTIFACT_REF_PATH);
    }
    try {
      ModelReference resolved = references.resolve(lease, ref, ARTIFACT_KIND);
      DocumentArtifact current = artifacts.inspect(lease, resolved.objectId());
      String digest = current.sourceHash() == null ? current.inputHash() : current.sourceHash();
      Optional<DocumentArtifact> replay =
          AgentToolNames.REVISE_DOCUMENT_ARTIFACT.equals(name)
              ? artifacts.recorded(lease, call.getToolUseBlock().getId())
              : Optional.empty();
      if (replay.isPresent() && !replay.get().id().equals(resolved.objectId())) {
        return error(call, CALL_CONFLICT, ARTIFACT_REF_PATH);
      }
      if (replay.isEmpty()
          && (current.version() != resolved.version()
              || !Objects.equals(digest, resolved.digest()))) {
        return error(call, "stale_reference", ARTIFACT_REF_PATH);
      }
      translated.put(FIELD_ARTIFACT_ID, current.id());
      if (AgentToolNames.REVISE_DOCUMENT_ARTIFACT.equals(name)) {
        translated.put(FIELD_EXPECTED_VERSION, resolved.version());
        translated.put(FIELD_KIND, current.kind().getCode());
      }
      return null;
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.NOT_FOUND) {
        throw failure;
      }
      return error(call, "invalid_reference", ARTIFACT_REF_PATH);
    }
  }

  private ToolResultBlock executeAction(
      RunLease lease,
      BooleanSupplier active,
      ManagedSandbox sandbox,
      ArtifactTool tool,
      ToolCallParam call,
      Map<String, Object> input,
      Set<String> kinds) {
    Object result;
    List<ContentBlock> images = List.of();
    boolean invalid = false;
    try {
      checkActionPayload(tool, input, kinds);
      result =
          tool == ArtifactTool.INSPECT
              ? inspectArtifact(lease, input)
              : prepareArtifact(lease, sandbox, call, input);
      if (result instanceof ArtifactReport report) {
        invalid = !SETTLED_STATUSES.contains(report.status());
        if (!invalid) {
          images = visualOutput(lease, tool, input, report);
        }
      }
    } catch (ArtifactSourceException failure) {
      result = invalidReport(List.of(failure.getIssue()), "correct_tool_arguments");
      invalid = true;
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.OPERATION_CONFLICT && input.containsKey(FIELD_EDITS)) {
        return error(call, "stale_or_unavailable_reference", ARTIFACT_REF_PATH);
      }
      if (!isCorrectableBusinessFailure(failure)) {
        throw failure;
      }
      DraftIssue issue =
          new DraftIssue(
              failure.getCode().name(),
              POINTER_ROOT,
              "请读取当前本人文章或作品，再修正身份、修订号与工具参数。",
              null,
              Map.of());
      result = invalidReport(List.of(issue), "read_current_source_and_correct_arguments");
      invalid = true;
    }
    authorize(lease, active);
    return buildActionResult(call, result, images, invalid);
  }

  private static void checkActionPayload(
      ArtifactTool tool, Map<String, Object> input, Set<String> kinds) {
    if (JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, POINTER_ROOT, "内联输入超过64KiB。");
    }
    if (tool == ArtifactTool.PREPARE && !kinds.contains(input.get(FIELD_KIND))) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_KIND), "作品类型未获任务授权。");
    }
  }

  private Object inspectArtifact(RunLease lease, Map<String, Object> input) {
    DocumentArtifact artifact = artifacts.inspect(lease, text(input, FIELD_ARTIFACT_ID, true));
    String rawView = text(input, FIELD_VIEW, false);
    InspectionView requestedView = parseInspectView(rawView);
    return requestedView == InspectionView.SOURCE
        ? sources.artifact(lease, artifact, text(input, FIELD_CURSOR, false))
        : ArtifactReport.of(artifact);
  }

  private static InspectionView parseInspectView(String rawView) {
    if (rawView == null) {
      return null;
    }
    return InspectionView.findByCode(rawView)
        .filter(INSPECT_VIEWS::contains)
        .orElseThrow(
            () ->
                problem(
                    CandidateIssueCode.INVALID_ARGUMENT,
                    pointer(FIELD_VIEW),
                    "选择summary/source/preview。"));
  }

  private ToolResultBlock buildActionResult(
      ToolCallParam call, Object result, List<ContentBlock> images, boolean invalid) {
    List<ContentBlock> outputBlocks = new ArrayList<>();
    TextBlock summaryBlock = TextBlock.builder().text(JsonUtils.toJson(result)).build();
    outputBlocks.add(summaryBlock);
    if (!invalid) {
      outputBlocks.addAll(images);
    }
    ToolResultBlock output = ToolResultBlock.of(outputBlocks);
    if (invalid) {
      output = output.withState(ToolResultState.ERROR);
    }
    return output.withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private List<ContentBlock> visualOutput(
      RunLease lease, ArtifactTool tool, Map<String, Object> input, ArtifactReport report) {
    if (tool != ArtifactTool.PREPARE && !VIEW_PREVIEW.equals(input.get(FIELD_VIEW))) {
      return List.of();
    }
    long page = input.containsKey(FIELD_PAGE) ? number(input, FIELD_PAGE) : 1;
    if (page > Integer.MAX_VALUE) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_PAGE), "页码超出范围。");
    }
    return visuals.images(lease, report, (int) page);
  }

  private ArtifactReport prepareArtifact(
      RunLease lease, ManagedSandbox sandbox, ToolCallParam call, Map<String, Object> input) {
    String kind = text(input, FIELD_KIND, true);
    ArtifactKind format =
        ArtifactKind.findByCode(kind)
            .orElseThrow(
                () ->
                    problem(
                        CandidateIssueCode.INVALID_ARGUMENT,
                        pointer(FIELD_KIND),
                        "选择mermaid/drawio/html/image。"));
    if (input.containsKey(FIELD_EXTERNAL_RESOURCES)
        && !(input.get(FIELD_EXTERNAL_RESOURCES) instanceof Boolean)) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_EXTERNAL_RESOURCES), "必须为boolean。");
    }
    String title = validateTitle(input);
    String alt = text(input, FIELD_ALT, false);
    Integer version = input.containsKey(FIELD_EXPECTED_VERSION) ? version(lease, input) : null;
    ArtifactCommand.ArtifactCommandBuilder builder =
        ArtifactCommand.builder()
            .kind(format)
            .externalResources(Boolean.TRUE.equals(input.get(FIELD_EXTERNAL_RESOURCES)))
            .artifactId(text(input, FIELD_ARTIFACT_ID, false))
            .expectedVersion(version)
            .title(title)
            .alt(alt);
    if (input.containsKey(FIELD_EDITS)) {
      String source = resolveEditedSource(lease, input, format, version, builder);
      builder.source(source);
    } else if (format == ArtifactKind.IMAGE) {
      String source = text(input, FIELD_SOURCE, false);
      String material = text(input, FIELD_SOURCE_MATERIAL_ID, false);
      String sandboxPath = text(input, FIELD_SANDBOX_PATH, false);
      if (source != null || material != null || sandboxPath == null) {
        throw problem(
            CandidateIssueCode.INVALID_ARGUMENT,
            pointer(FIELD_SANDBOX_PATH),
            "image 作品仅接受 sandboxPath，不接受内联 source 或 sourceMaterialId。");
      }
      byte[] imageBytes = readSandboxFile(sandbox, sandboxPath, 6 * 1024 * 1024);
      String fileName =
          sandboxPath.contains("/")
              ? sandboxPath.substring(sandboxPath.lastIndexOf('/') + 1)
              : sandboxPath;
      builder.imageBytes(imageBytes).fileName(fileName);
    } else {
      String source = resolveArtifactSource(lease, sandbox, input);
      builder.source(source);
    }
    ArtifactCommand command = builder.build();
    return ArtifactReport.of(artifacts.prepare(lease, call.getToolUseBlock().getId(), command));
  }

  private String resolveEditedSource(
      RunLease lease,
      Map<String, Object> input,
      ArtifactKind kind,
      Integer version,
      ArtifactCommand.ArtifactCommandBuilder builder) {
    if (kind == ArtifactKind.IMAGE
        || input.containsKey(FIELD_SOURCE)
        || input.containsKey(FIELD_SANDBOX_PATH)
        || version != null && input.containsKey(FIELD_SOURCE_MATERIAL_ID)) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT,
          pointer(FIELD_EDITS),
          "edits 仅用于文本作品，与 source、sandboxPath 互斥；修订时只编辑 artifactRef 指定的版本。");
    }
    List<ArtifactSourceEdits.Edit> edits = parseSourceEdits(input.get(FIELD_EDITS));
    String original;
    if (version != null) {
      String id = text(input, FIELD_ARTIFACT_ID, true);
      DocumentArtifact base = artifacts.inspectVersion(lease, id, version);
      if (base.sourceAssetId() == null) {
        throw problem(
            CandidateIssueCode.INVALID_ARGUMENT,
            ARTIFACT_REF_PATH,
            "该版本没有可读源码，请提供 source 或 sandboxPath 进行整份修订。");
      }
      if (kind == ArtifactKind.HTML
          && !input.containsKey(FIELD_EXTERNAL_RESOURCES)
          && base.node() != null
          && base.node().get("attrs") instanceof Map<?, ?> attrs) {
        builder.externalResources(
            Boolean.TRUE.equals(attrs.get(TiptapAttributes.EXTERNAL_RESOURCES)));
      }
      original = sources.artifactText(lease, base);
    } else {
      String material = text(input, FIELD_SOURCE_MATERIAL_ID, true);
      MaterialContent frozen =
          materialStore.readMaterial(lease.ownerId(), lease.taskId(), material);
      ArtifactOrigin origin =
          BlockSources.editableOrigin(frozen.metadata(), kind)
              .orElseThrow(
                  () ->
                      problem(
                          CandidateIssueCode.INVALID_ARGUMENT,
                          pointer(FIELD_SOURCE_MATERIAL_ID),
                          "请读取当前任务中与 kind 匹配的可编辑文章作品源码。"));
      builder.sourceOrigin(origin);
      if (!input.containsKey(FIELD_EXTERNAL_RESOURCES)) {
        builder.externalResources(origin.externalResources());
      }
      if (kind.exceedsTextSourceBudget(
          frozen.metadata().byteSize(), frozen.metadata().characters())) {
        throw problem(
            ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED,
            pointer(FIELD_SOURCE_MATERIAL_ID),
            "冻结材料超过当前作品的源码预算。");
      }
      original = materials.content(lease.ownerId(), frozen);
    }
    return ArtifactSourceEdits.apply(kind, original, edits);
  }

  private static List<ArtifactSourceEdits.Edit> parseSourceEdits(Object raw) {
    if (!(raw instanceof List<?> entries)
        || entries.isEmpty()
        || entries.size() > ArtifactSourceEdits.MAX_EDITS) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_EDITS), "edits 必须包含 1 至 32 项。");
    }
    List<ArtifactSourceEdits.Edit> edits = new ArrayList<>(entries.size());
    for (Object entry : entries) {
      if (!(entry instanceof Map<?, ?> pair)
          || pair.size() != 2
          || !(pair.get(FIELD_OLD_TEXT) instanceof String oldText)
          || !validEditText(oldText)
          || oldText.isEmpty()
          || !(pair.get(FIELD_NEW_TEXT) instanceof String newText)
          || !validEditText(newText)) {
        throw problem(
            CandidateIssueCode.INVALID_ARGUMENT,
            pointer(FIELD_EDITS) + "/" + edits.size(),
            "每项必须含 oldText、newText 两个有效字符串，仅 newText 可为空。");
      }
      edits.add(new ArtifactSourceEdits.Edit(oldText, newText));
    }
    return edits;
  }

  private static boolean validEditText(String text) {
    return text.length() <= 50000
        && text.indexOf('\0') < 0
        && StandardCharsets.UTF_8.newEncoder().canEncode(text);
  }

  private String resolveArtifactSource(
      RunLease lease, ManagedSandbox sandbox, Map<String, Object> input) {
    String source = text(input, FIELD_SOURCE, false);
    String material = text(input, FIELD_SOURCE_MATERIAL_ID, false);
    String sandboxPath = text(input, FIELD_SANDBOX_PATH, false);
    int provided =
        (source != null ? 1 : 0) + (material != null ? 1 : 0) + (sandboxPath != null ? 1 : 0);
    if (provided != 1) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT,
          pointer(FIELD_SOURCE),
          "source、sourceMaterialId 与 sandboxPath 必须恰好提供一项。");
    }
    if (source != null) {
      return source;
    }
    if (sandboxPath != null) {
      byte[] bytes = readSandboxFile(sandbox, sandboxPath, 5 * 1024 * 1024);
      return new String(bytes, StandardCharsets.UTF_8);
    }
    MaterialContent frozen = materialStore.readMaterial(lease.ownerId(), lease.taskId(), material);
    if (frozen.metadata().byteSize() > 5 * 1024 * 1024) {
      throw problem(
          ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED,
          pointer(FIELD_SOURCE_MATERIAL_ID),
          "冻结材料超过源码预算。");
    }
    return materials.content(lease.ownerId(), frozen);
  }

  private byte[] readSandboxFile(ManagedSandbox sandbox, String sandboxPath, int maxBytes) {
    if (sandbox == null) {
      throw problem(
          ArtifactIssueCode.DEPENDENCY_UNAVAILABLE, pointer(FIELD_SANDBOX_PATH), "当前任务未启用沙箱。");
    }
    try {
      byte[] bytes = sandbox.downloadFile(sandboxPath);
      if (bytes == null || bytes.length == 0) {
        throw problem(
            ArtifactIssueCode.SOURCE_ENCODING_INVALID, pointer(FIELD_SANDBOX_PATH), "沙箱文件为空或不存在。");
      }
      if (bytes.length > maxBytes) {
        throw problem(
            ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED, pointer(FIELD_SANDBOX_PATH), "沙箱文件超过大小预算。");
      }
      return bytes;
    } catch (ArtifactSourceException invalid) {
      throw invalid;
    } catch (SandboxFailure failed) {
      if (SandboxFailureCode.findByCode(failed.getCode())
          .filter(SandboxFailureCode::isFatal)
          .isPresent()) {
        sandbox.recordFatal(failed);
        throw failed;
      }
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT,
          pointer(FIELD_SANDBOX_PATH),
          "无法读取指定的沙箱路径，请检查路径是否存在。");
    } catch (BusinessException business) {
      throw business;
    } catch (Exception failed) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_SANDBOX_PATH), "无法读取指定的沙箱文件。");
    }
  }

  private static String validateTitle(Map<String, Object> input) {
    String title = text(input, FIELD_TITLE, false);
    if (title != null
        && (title.isBlank()
            || title.codePointCount(0, title.length()) > 200
            || title.codePoints().anyMatch(Character::isISOControl))) {
      throw problem(CandidateIssueCode.TITLE_INVALID, pointer(FIELD_TITLE), "标题需1–200码点且不含控制符。");
    }
    return title;
  }

  private ToolResultBlock discard(RunLease lease, BooleanSupplier active, ToolCallParam call) {
    authorizeActive(active);
    Map<String, Object> input = call.getInput();
    if (!isValidDiscardInput(input)) {
      return error(call, INVALID_ARGUMENT, POINTER_ROOT);
    }
    String ref = (String) input.get(FIELD_ARTIFACT_REF);
    String reason = (String) input.get(FIELD_REASON);
    try {
      calls.claim(lease, call.getToolUseBlock().getId(), call.getToolUseBlock().getName(), input);
      ModelReference reference = references.resolve(lease, ref, ARTIFACT_KIND);
      DocumentArtifact abandoned =
          artifacts.discard(lease, call.getToolUseBlock().getId(), reference, reason);
      authorizeActive(active);
      String encoded =
          JsonUtils.toJson(
              Map.of(
                  FIELD_STATUS,
                  abandoned.state().getCode(),
                  FIELD_ARTIFACT_REF,
                  ref,
                  FIELD_REASON,
                  reason));
      return ToolResultBlock.text(encoded)
          .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
    } catch (BusinessException failure) {
      if (!isCorrectableBusinessFailure(failure)
          && failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
        throw failure;
      }
      return error(call, "cannot_discard", ARTIFACT_REF_PATH);
    }
  }

  private static boolean isValidDiscardInput(Map<String, Object> input) {
    return input != null
        && input.keySet().equals(DISCARD_FIELDS)
        && input.get(FIELD_ARTIFACT_REF) instanceof String ref
        && !ref.isBlank()
        && input.get(FIELD_REASON) instanceof String reason
        && !reason.isBlank();
  }

  private ToolResultBlock translate(RunLease lease, ToolCallParam call, ToolResultBlock output) {
    List<ContentBlock> blocks = new ArrayList<>();
    boolean stopped = false;
    for (ContentBlock block : output.getOutput()) {
      if (!(block instanceof TextBlock text)) {
        blocks.add(block);
        continue;
      }
      Map<String, Object> data = parseJsonObject(text.getText());
      if (data == null) {
        blocks.add(block);
        continue;
      }
      if (translateArtifactPayload(lease, call, data)) {
        stopped = true;
      }
      TextBlock translatedBlock = TextBlock.builder().text(JsonUtils.toJson(data)).build();
      blocks.add(translatedBlock);
    }
    return ToolResultBlock.of(blocks, output.getMetadata())
        .withState(stopped ? ToolResultState.ERROR : output.getState())
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private static Map<String, Object> parseJsonObject(String json) {
    try {
      return new LinkedHashMap<>(JsonUtils.fromJson(json, Map.class));
    } catch (RuntimeException ignored) {
      return null;
    }
  }

  private boolean translateArtifactPayload(
      RunLease lease, ToolCallParam call, Map<String, Object> data) {
    if (!(data.get(FIELD_ARTIFACT_ID) instanceof String id)
        || !(data.get(FIELD_ARTIFACT_VERSION) instanceof Number version)) {
      return false;
    }
    boolean stopped = false;
    issueArtifactReference(lease, id, version.intValue(), data);
    if (NEEDS_CORRECTION.equals(data.get(FIELD_STATUS))) {
      stopped = stopIfNoProgress(lease, call, id, version.intValue(), data);
    }
    data.remove(FIELD_ARTIFACT_ID);
    data.remove(FIELD_ARTIFACT_VERSION);
    data.remove(FIELD_SOURCE_HASH);
    enrichMermaidMetadata(data);
    return stopped;
  }

  private void issueArtifactReference(
      RunLease lease, String id, int version, Map<String, Object> data) {
    String digest = (String) data.get(FIELD_SOURCE_HASH);
    if (digest == null) {
      DocumentArtifact current = artifacts.inspect(lease, id);
      digest =
          (current.version() == version ? current : artifacts.inspectVersion(lease, id, version))
              .inputHash();
    }
    if (digest != null) {
      ModelReference ref = references.issue(lease, ARTIFACT_KIND, id, version, digest);
      data.put(FIELD_ARTIFACT_REF, ref.ref());
    }
  }

  private boolean stopIfNoProgress(
      RunLease lease, ToolCallParam call, String id, int version, Map<String, Object> data) {
    DocumentArtifact current = artifacts.inspect(lease, id);
    if (current.version() != version
        || current.requestHash() == null
        || current.issues().isEmpty()
        || !progress.observe(
            lease,
            ARTIFACT_KIND,
            id,
            current.requestHash(),
            ContentDigests.sha256(JsonUtils.toCanonicalJson(current.issues())),
            call.getToolUseBlock().getId())) {
      return false;
    }
    DocumentArtifact halted = artifacts.stopAfterNoProgress(lease, id, version);
    data.put(FIELD_STATUS, halted.state().getCode());
    List<Object> issues = new ArrayList<>(halted.issues());
    if (halted.issues().stream().noneMatch(issue -> "no_progress".equals(issue.code()))) {
      issues.add(Map.of(FIELD_CODE, "no_progress", FIELD_PATH, pointer(FIELD_SOURCE)));
    }
    data.put(FIELD_ISSUES, issues);
    data.put(FIELD_REPAIR_ATTEMPTS, 0);
    return true;
  }

  private static void enrichMermaidMetadata(Map<String, Object> data) {
    if (!KIND_MERMAID.equals(data.get(FIELD_KIND))) {
      return;
    }
    data.put("resolvedNodeType", "codeBlock");
    data.put("language", KIND_MERMAID);
    boolean ready = "ready".equals(data.get(FIELD_STATUS));
    boolean hasPages = data.get("pages") instanceof List<?> pages && !pages.isEmpty();
    data.put("previewable", ready && hasPages);
  }

  private ToolResultBlock error(ToolCallParam call, String code, String path) {
    String encoded =
        JsonUtils.toJson(
            Map.of(
                FIELD_STATUS,
                NEEDS_CORRECTION,
                FIELD_ISSUES,
                List.of(Map.of(FIELD_CODE, code, FIELD_PATH, path))));
    return ToolResultBlock.text(encoded)
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private static Map<String, Object> invalidReport(List<DraftIssue> issues, String nextAction) {
    return Map.of(
        FIELD_STATUS,
        ArtifactState.INVALID.getCode(),
        FIELD_ISSUES,
        issues,
        "nextAction",
        nextAction);
  }

  private static boolean isCorrectableBusinessFailure(BusinessException failure) {
    return failure.getCode() == ErrorCode.NOT_FOUND
        || failure.getCode() == ErrorCode.REVISION_CONFLICT
        || failure.getCode() == ErrorCode.INVALID_INPUT;
  }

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

  private static int version(RunLease lease, Map<String, Object> input) {
    long value = number(input, FIELD_EXPECTED_VERSION);
    int maximum = 3;
    if (value > maximum) {
      throw problem(
          CandidateIssueCode.INVALID_ARGUMENT, pointer(FIELD_EXPECTED_VERSION), "作品版本超出当前修正限额。");
    }
    return (int) value;
  }

  private static long number(Map<String, Object> input, String key) {
    Object value = input.get(key);
    if (!(value instanceof Integer || value instanceof Long) || ((Number) value).longValue() < 1) {
      throw problem(CandidateIssueCode.INVALID_ARGUMENT, pointer(key), "必须为正整数。");
    }
    return ((Number) value).longValue();
  }

  private static ArtifactSourceException problem(
      CandidateIssueCode code, String path, String message) {
    return BlockSourceTool.problem(code, path, message);
  }

  private static ArtifactSourceException problem(
      ArtifactIssueCode code, String path, String message) {
    return BlockSourceTool.problem(code, path, message);
  }

  private static void authorizeActive(BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    authorizeActive(active);
    fence.fenced(lease, () -> true);
  }
}
