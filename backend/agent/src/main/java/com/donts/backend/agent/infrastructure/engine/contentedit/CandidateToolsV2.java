package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** v2 工具逐步接入期间不注册到任务，旧工具继续服务在途任务。 */
@Component
@RequiredArgsConstructor
public class CandidateToolsV2 {
  /** 协议字段 FIELD_CANDIDATE_REF。 */
  private static final String FIELD_CANDIDATE_REF = "candidateRef";

  /** 协议字段 FIELD_TITLE。 */
  private static final String FIELD_TITLE = "title";

  /** 协议字段 FIELD_FORMAT。 */
  private static final String FIELD_FORMAT = "format";

  /** 协议字段 FORMAT_MARKDOWN。 */
  private static final String FORMAT_MARKDOWN = "markdown";

  /** 协议字段 VIEW_NATIVE。 */
  private static final String VIEW_NATIVE = "native";

  /** 协议字段 FIELD_BODY。 */
  private static final String FIELD_BODY = "body";

  /** 协议字段 TYPE_DOC。 */
  private static final String TYPE_DOC = "doc";

  /** 协议字段 FIELD_ARTIFACT_REF。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** 协议字段 TYPE_STRING。 */
  private static final String TYPE_STRING = "string";

  /** 协议字段 FIELD_CONTENT。 */
  private static final String FIELD_CONTENT = "content";

  /** 协议字段 FIELD_TEXT。 */
  private static final String FIELD_TEXT = "text";

  /** 协议字段 FIELD_CODE。 */
  private static final String FIELD_CODE = "code";

  /** 协议字段 NEEDS_CORRECTION。 */
  private static final String NEEDS_CORRECTION = "needs_correction";

  /** 协议字段 FIELD_TYPE。 */
  private static final String FIELD_TYPE = "type";

  /** 协议字段 TYPE_OBJECT。 */
  private static final String TYPE_OBJECT = "object";

  /** 协议字段 FIELD_OPERATIONS。 */
  private static final String FIELD_OPERATIONS = "operations";

  /** 协议字段 FIELD_VIEW。 */
  private static final String FIELD_VIEW = "view";

  /** 协议字段 FIELD_DOCUMENT_ID。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 协议字段 FIELD_BASE_REVISION。 */
  private static final String FIELD_BASE_REVISION = "baseRevision";

  /** 协议字段 UNEXPECTED_FIELD。 */
  private static final String UNEXPECTED_FIELD = "unexpected_field";

  /** 协议字段 INVALID_ARGUMENT。 */
  private static final String INVALID_ARGUMENT = "invalid_argument";

  /** 协议字段 CANDIDATE_REF_PATH。 */
  private static final String CANDIDATE_REF_PATH = "/candidateRef";

  /** 协议字段 CANDIDATE_KIND。 */
  private static final String CANDIDATE_KIND = "candidate";

  /** 协议字段 STALE_REFERENCE。 */
  private static final String STALE_REFERENCE = "stale_reference";

  /** 协议字段 FIELD_STATUS。 */
  private static final String FIELD_STATUS = "status";

  /** 放弃原因字段。 */
  private static final String FIELD_REASON = "reason";

  /** 能力查询工具名。 */
  private static final String CAPABILITIES = "get_document_capabilities";

  /** 协议字段 FIELD_ISSUES。 */
  private static final String FIELD_ISSUES = "issues";

  /** 提供当前任务的文章读取工具与读取范围校验。 */
  private final CandidateTools documentTools;

  /** 协作依赖 candidates。 */
  private final DocumentCandidates candidates;

  /** 协作依赖 references。 */
  private final ModelReferences references;

  /** 协作依赖 fence。 */
  private final TaskFence fence;

  /** 协作依赖 agentBlockingScheduler。 */
  private final Scheduler agentBlockingScheduler;

  /** 协作依赖 artifactReferences。 */
  private final ModelArtifactReferences artifactReferences;

  /** 协作依赖 progress。 */
  private final CorrectionProgress progress;

  /** 原始输入的持久幂等账本。 */
  private final ModelToolCalls calls;

  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active) {
    Toolkit toolkit = documentTools.readToolkit(lease, active);
    adaptCapabilities(toolkit);
    toolkit.registerTool(
        new SchemaOnlyTool(
            "apply_document_candidate",
            "向用户展示审批卡片，请求确认精确候选。用户要求确认后保存时也必须调用；首次调用只暂停请求确认，不提前保存。用户批准恢复后 status=applied 和正式回执才表示已保存；不得重复派发。",
            ToolSchemas.object(
                Map.of(FIELD_CANDIDATE_REF, ToolSchemas.string()), List.of(FIELD_CANDIDATE_REF))));
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_TITLE, ToolSchemas.string());
    properties.put(FIELD_FORMAT, ToolSchemas.stringEnum(List.of(FORMAT_MARKDOWN, VIEW_NATIVE)));
    properties.put(FIELD_BODY, Map.of(FIELD_TYPE, List.of(TYPE_STRING, TYPE_OBJECT)));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name("prepare_document_create")
            .description(
                "准备新文章，不保存；标题、格式和正文必填，不提供候选身份。正文用实际来源URL；dontskb-material引用只用于聊天，不能写入文章正文。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(properties, List.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY)));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> create(lease, active, call))
                .map(block -> track(lease, call, block))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    Map<String, Object> revise = new LinkedHashMap<>();
    revise.put(FIELD_CANDIDATE_REF, ToolSchemas.string());
    revise.put(FIELD_TITLE, ToolSchemas.string());
    revise.put(FIELD_FORMAT, ToolSchemas.stringEnum(List.of(FORMAT_MARKDOWN, VIEW_NATIVE)));
    revise.put(FIELD_BODY, Map.of(FIELD_TYPE, List.of(TYPE_STRING, TYPE_OBJECT)));
    revise.put(FIELD_OPERATIONS, ToolSchemas.array(operationSchema(), 100));
    ToolBase.Builder revision =
        ToolBase.builder()
            .name("revise_document_candidate")
            .description("用完整替换输入修正精确候选，不更改目标。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(revise, List.of(FIELD_CANDIDATE_REF)));
    toolkit.registerTool(
        new ToolBase(revision) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> revise(lease, active, call, revise.keySet()))
                .map(block -> track(lease, call, block))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    ToolBase.Builder inspect =
        ToolBase.builder()
            .name("inspect_document_candidate")
            .description("准备结果已含summary校验回执；回执省略正文或变化范围时直接view=native核对精确候选，不先重复读summary。")
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        FIELD_CANDIDATE_REF,
                        ToolSchemas.string(),
                        FIELD_VIEW,
                        ToolSchemas.stringEnum(List.of("summary", VIEW_NATIVE))),
                    List.of(FIELD_CANDIDATE_REF)));
    toolkit.registerTool(
        new ToolBase(inspect) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> inspect(lease, active, call))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    Map<String, Object> edit = new LinkedHashMap<>();
    edit.put(FIELD_DOCUMENT_ID, ToolSchemas.string());
    edit.put(FIELD_BASE_REVISION, ToolSchemas.integerMin(1));
    edit.put(FIELD_TITLE, ToolSchemas.string());
    edit.put(FIELD_OPERATIONS, ToolSchemas.array(operationSchema(), 100));
    ToolBase.Builder editDefinition =
        ToolBase.builder()
            .name("prepare_document_edit")
            .description("基于已读修订准备结构化文档修改。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    edit, List.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_OPERATIONS)));
    toolkit.registerTool(
        new ToolBase(editDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> edit(lease, active, call, edit.keySet()))
                .map(block -> track(lease, call, block))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    ToolBase.Builder discardDefinition =
        ToolBase.builder()
            .name("discard_document_candidate")
            .description("显式放弃未提交的候选，保留历史与原因。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        FIELD_CANDIDATE_REF,
                        ToolSchemas.string(),
                        FIELD_REASON,
                        ToolSchemas.string()),
                    List.of(FIELD_CANDIDATE_REF, FIELD_REASON)));
    toolkit.registerTool(
        new ToolBase(discardDefinition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> discard(lease, active, call))
                .subscribeOn(agentBlockingScheduler);
          }
        });
    return toolkit;
  }

  private ToolResultBlock discard(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    return fence.fenced(
        lease,
        () -> {
          Map<String, Object> input = call.getInput();
          if (input == null
              || !input.keySet().equals(Set.of(FIELD_CANDIDATE_REF, FIELD_REASON))
              || !(input.get(FIELD_CANDIDATE_REF) instanceof String ref)
              || ref.isBlank()
              || !(input.get(FIELD_REASON) instanceof String reason)
              || reason.isBlank()) {
            return error(call, INVALID_ARGUMENT, "/", "提供候选引用和放弃原因。");
          }
          try {
            calls.claim(
                lease, call.getToolUseBlock().getId(), call.getToolUseBlock().getName(), input);
            ModelReference reference = references.resolve(lease, ref, CANDIDATE_KIND);
            CandidateView result =
                candidates.discard(lease, call.getToolUseBlock().getId(), reference, reason);
            return ToolResultBlock.text(
                    JsonUtils.toJson(
                        Map.of(
                            FIELD_STATUS,
                            result.status(),
                            FIELD_CANDIDATE_REF,
                            ref,
                            FIELD_REASON,
                            reason)))
                .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
          } catch (BusinessException failure) {
            if (failure.getCode() != ErrorCode.NOT_FOUND
                && failure.getCode() != ErrorCode.OPERATION_CONFLICT
                && failure.getCode() != ErrorCode.INVALID_INPUT) {
              throw failure;
            }
            return error(call, "cannot_discard", CANDIDATE_REF_PATH, "候选已提交、引用无效或不可放弃。");
          }
        });
  }

  private void adaptCapabilities(Toolkit toolkit) {
    AgentTool delegate = toolkit.getTool(CAPABILITIES);
    if (delegate == null) {
      return;
    }
    toolkit.removeTool(CAPABILITIES);
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(CAPABILITIES)
            .description(delegate.getDescription())
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(delegate.getParameters());
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return delegate
                .callAsync(call)
                .map(
                    output -> {
                      List<ContentBlock> blocks = new ArrayList<>();
                      for (ContentBlock block : output.getOutput()) {
                        if (!(block instanceof TextBlock text)) {
                          blocks.add(block);
                          continue;
                        }
                        Map<String, Object> directory =
                            new LinkedHashMap<>(JsonUtils.fromJson(text.getText(), Map.class));
                        if (directory.containsKey("artifactPreparation")) {
                          Set<String> names = new TreeSet<>(DocumentTool.NAMES);
                          names.add("revise_document_candidate");
                          directory.put("candidateTools", names);
                          directory.put(
                              "nativeBodyExample",
                              Map.of(
                                  FIELD_TYPE,
                                  TYPE_DOC,
                                  FIELD_CONTENT,
                                  List.of(
                                      Map.of(
                                          FIELD_TYPE,
                                          "artifact",
                                          FIELD_ARTIFACT_REF,
                                          "<READY artifactRef>"))));
                          directory.put(
                              "artifactPreparation",
                              Map.of(
                                  "html",
                                  "structure_only",
                                  "graphics",
                                  "requires_fixed_renderer_image",
                                  "reference",
                                  Map.of(
                                      FIELD_TYPE,
                                      "artifact",
                                      FIELD_ARTIFACT_REF,
                                      "READY version reference")));
                        }
                        TextBlock adapted =
                            TextBlock.builder().text(JsonUtils.toJson(directory)).build();
                        blocks.add(adapted);
                      }
                      return ToolResultBlock.of(blocks, output.getMetadata())
                          .withState(output.getState())
                          .withIdAndName(
                              call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
                    });
          }
        });
  }

  private static Map<String, Object> operationSchema() {
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(
        FIELD_TYPE,
        ToolSchemas.stringEnum(
            List.of(
                "insert_blocks",
                "replace_block",
                "set_content",
                "set_attributes",
                "replace_text",
                "move_blocks",
                "delete_blocks",
                "format_text",
                "convert_block",
                "wrap_blocks",
                "unwrap_block",
                "edit_list",
                "edit_columns",
                "edit_table",
                "replace_artifact")));
    properties.put("blockId", ToolSchemas.string());
    properties.put("blockIds", ToolSchemas.array(ToolSchemas.string(), 100));
    properties.put("parentBlockId", ToolSchemas.string());
    properties.put("beforeBlockId", ToolSchemas.string());
    properties.put("nodes", ToolSchemas.array(ToolSchemas.openObject(), 100));
    properties.put("node", ToolSchemas.openObject());
    properties.put(FIELD_CONTENT, ToolSchemas.array(ToolSchemas.openObject(), 100));
    properties.put("attributes", ToolSchemas.openObject());
    properties.put(FIELD_TEXT, ToolSchemas.string());
    properties.put("replacement", ToolSchemas.string());
    properties.put("expectedOccurrences", ToolSchemas.integerMin(1));
    properties.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    return Map.of(
        FIELD_TYPE,
        TYPE_OBJECT,
        "properties",
        properties,
        "required",
        List.of(FIELD_TYPE),
        "additionalProperties",
        true);
  }

  private ToolResultBlock edit(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call, Set<String> fields) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    return fence.fenced(
        lease,
        () -> {
          ToolResultBlock replay = replay(lease, call);
          if (replay != null) {
            return replay;
          }
          Map<String, Object> input = call.getInput();
          if (input == null || !fields.containsAll(input.keySet())) {
            return error(call, UNEXPECTED_FIELD, "/", "仅填写文档、修订、标题和操作。");
          }
          if (!(input.get(FIELD_DOCUMENT_ID) instanceof String id)
              || id.isBlank()
              || !(input.get(FIELD_BASE_REVISION) instanceof Number revision)
              || revision.longValue() < 1
              || revision.doubleValue() != revision.longValue()
              || !(input.get(FIELD_OPERATIONS) instanceof List<?>)
              || input.containsKey(FIELD_TITLE) && !(input.get(FIELD_TITLE) instanceof String)) {
            return error(call, INVALID_ARGUMENT, "/", "提供已读文档、修订及操作数组。");
          }
          try {
            CandidateCommand command =
                CandidateCommand.builder()
                    .mode(CandidateMode.EDIT)
                    .documentId(id)
                    .baseRevision(revision.longValue())
                    .title((String) input.get(FIELD_TITLE))
                    .operations(artifactReferences.resolve(lease, input.get(FIELD_OPERATIONS)))
                    .build();
            return output(
                lease, call, candidates.prepareV2(lease, call.getToolUseBlock().getId(), command));
          } catch (
              com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException
                  failure) {
            return error(
                call,
                failure.getIssue().code(),
                failure.getIssue().path(),
                failure.getIssue().message());
          }
        });
  }

  private ToolResultBlock inspect(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    return fence.fenced(
        lease,
        () -> {
          Map<String, Object> input = call.getInput();
          if (input == null
              || !Set.of(FIELD_CANDIDATE_REF, FIELD_VIEW).containsAll(input.keySet())
              || !(input.get(FIELD_CANDIDATE_REF) instanceof String ref)
              || ref.isBlank()
              || input.containsKey(FIELD_VIEW)
                  && !Set.of("summary", VIEW_NATIVE).contains(input.get(FIELD_VIEW))) {
            return error(call, INVALID_ARGUMENT, CANDIDATE_REF_PATH, "提供引用和合法视图。");
          }
          try {
            ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
            CandidateInspection inspection =
                candidates.inspect(lease, resolved.objectId(), resolved.version());
            if (!DocumentCandidates.referenceDigest(inspection.candidate())
                .equals(resolved.digest())) {
              return error(call, STALE_REFERENCE, CANDIDATE_REF_PATH, "候选版本不匹配。");
            }
            Object result =
                VIEW_NATIVE.equals(input.get(FIELD_VIEW))
                    ? inspection
                    : candidates.verification(lease, resolved.objectId(), resolved.version());
            String json = JsonUtils.toJson(result);
            if (json.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 65536) {
              return error(call, "scope_required", "/view", "内容超过读取范围，请缩小范围。");
            }
            return ToolResultBlock.text(json)
                .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
          } catch (BusinessException failure) {
            if (failure.getCode() != ErrorCode.NOT_FOUND
                && failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
              throw failure;
            }
            return error(call, STALE_REFERENCE, CANDIDATE_REF_PATH, "引用不存在或已过期。");
          }
        });
  }

  private ToolResultBlock revise(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call, Set<String> allowed) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    return fence.fenced(
        lease,
        () -> {
          ToolResultBlock replay = replay(lease, call);
          if (replay != null) {
            return replay;
          }
          Map<String, Object> input = call.getInput();
          if (input == null) {
            return error(call, INVALID_ARGUMENT, "/", "参数必须是对象。");
          }
          for (String key : input.keySet()) {
            if (!allowed.contains(key)) {
              return error(call, UNEXPECTED_FIELD, "/" + key, "删除未知字段。");
            }
          }
          if (!(input.get(FIELD_CANDIDATE_REF) instanceof String ref) || ref.isBlank()) {
            return error(call, INVALID_ARGUMENT, CANDIDATE_REF_PATH, "提供服务端返回的引用。");
          }
          ToolResultBlock bodyError = bodyError(call, input);
          if (bodyError != null) {
            return bodyError;
          }
          try {
            ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
            CandidateCommand replacement =
                CandidateCommand.builder()
                    .title((String) input.get(FIELD_TITLE))
                    .format((String) input.get(FIELD_FORMAT))
                    .body(artifactReferences.resolve(lease, input.get(FIELD_BODY)))
                    .operations(artifactReferences.resolve(lease, input.get(FIELD_OPERATIONS)))
                    .build();
            return output(
                lease,
                call,
                candidates.revise(lease, call.getToolUseBlock().getId(), resolved, replacement));
          } catch (
              com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException
                  failure) {
            return error(
                call,
                failure.getIssue().code(),
                failure.getIssue().path(),
                failure.getIssue().message());
          } catch (BusinessException failure) {
            if (failure.getCode() == ErrorCode.NOT_FOUND
                || failure.getCode() == ErrorCode.OPERATION_CONFLICT
                || failure.getCode() == ErrorCode.INVALID_INPUT) {
              return error(
                  call,
                  failure.getCode() == ErrorCode.OPERATION_CONFLICT
                      ? STALE_REFERENCE
                      : "invalid_reference",
                  CANDIDATE_REF_PATH,
                  "引用无效或已过期，请重新读取当前目标。");
            }
            throw failure;
          }
        });
  }

  private ToolResultBlock create(ExecutionLease lease, BooleanSupplier active, ToolCallParam call) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    ToolResultBlock replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    Map<String, Object> input = call.getInput();
    if (input != null) {
      for (String key : input.keySet()) {
        if (!Set.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY).contains(key)) {
          return error(call, UNEXPECTED_FIELD, "/" + key, "删除该字段，仅填写标题、格式和正文。");
        }
      }
    }
    if (input == null
        || !(input.get(FIELD_TITLE) instanceof String title)
        || title.isBlank()
        || !(input.get(FIELD_FORMAT) instanceof String format)
        || !Set.of(FORMAT_MARKDOWN, VIEW_NATIVE).contains(format)
        || !input.containsKey(FIELD_BODY)) {
      return error(call, INVALID_ARGUMENT, "/", "填写 title、format 和对应格式的 body。");
    }
    ToolResultBlock bodyError = bodyError(call, input);
    if (bodyError != null) {
      return bodyError;
    }
    return fence.fenced(
        lease,
        () -> {
          try {
            CandidateCommand command =
                CandidateCommand.builder()
                    .mode(CandidateMode.CREATE)
                    .title(title)
                    .format(format)
                    .body(artifactReferences.resolve(lease, input.get(FIELD_BODY)))
                    .build();
            return output(
                lease, call, candidates.prepareV2(lease, call.getToolUseBlock().getId(), command));
          } catch (
              com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException
                  failure) {
            return error(
                call,
                failure.getIssue().code(),
                failure.getIssue().path(),
                failure.getIssue().message());
          }
        });
  }

  private ToolResultBlock bodyError(ToolCallParam call, Map<String, Object> input) {
    Object format = input.get(FIELD_FORMAT);
    if (!input.containsKey(FIELD_BODY)
        || !(format instanceof String)
        || !Set.of(FORMAT_MARKDOWN, VIEW_NATIVE).contains(format)) {
      return null;
    }
    Object body = input.get(FIELD_BODY);
    boolean valid =
        FORMAT_MARKDOWN.equals(format)
            ? body instanceof String
            : body instanceof Map<?, ?> map && TYPE_DOC.equals(map.get(FIELD_TYPE));
    if (valid) {
      return null;
    }
    String actual =
        body == null
            ? "null"
            : body instanceof String
                ? TYPE_STRING
                : body instanceof Map<?, ?>
                    ? "object"
                    : body instanceof List<?>
                        ? "array"
                        : body instanceof Boolean
                            ? "boolean"
                            : body instanceof Number ? "number" : "unknown";
    Map<String, Object> issue = new LinkedHashMap<>();
    issue.put(FIELD_CODE, INVALID_ARGUMENT);
    issue.put("path", "/body");
    issue.put(
        "message",
        FORMAT_MARKDOWN.equals(format)
            ? "Markdown 正文必须是字符串。"
            : "原生正文必须是 doc 对象。可以使用服务端返回的 artifactRef。 ");
    issue.put("expected", FORMAT_MARKDOWN.equals(format) ? TYPE_STRING : "native doc object");
    issue.put("actual", actual);
    if (VIEW_NATIVE.equals(format)) {
      issue.put(
          "example",
          Map.of(
              FIELD_TYPE,
              TYPE_DOC,
              FIELD_CONTENT,
              List.of(
                  Map.of(
                      FIELD_TYPE,
                      "paragraph",
                      FIELD_CONTENT,
                      List.of(Map.of(FIELD_TYPE, FIELD_TEXT, FIELD_TEXT, "正文"))))));
    }
    return ToolResultBlock.text(
            JsonUtils.toJson(Map.of(FIELD_STATUS, NEEDS_CORRECTION, FIELD_ISSUES, List.of(issue))))
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private ToolResultBlock replay(ExecutionLease lease, ToolCallParam call) {
    try {
      calls.claim(
          lease, call.getToolUseBlock().getId(), call.getToolUseBlock().getName(), call.getInput());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
        throw failure;
      }
      return error(call, "call_conflict", "/", "同一调用标识已用于不同输入。");
    }
    return candidates
        .recordedV2(lease, call.getToolUseBlock().getId())
        .map(view -> output(lease, call, view))
        .orElse(null);
  }

  private ToolResultBlock output(ExecutionLease lease, ToolCallParam call, CandidateView view) {
    Map<String, Object> result = new LinkedHashMap<>();
    result.put(FIELD_STATUS, view.status());
    result.put(FIELD_ISSUES, view.issues());
    result.put("warnings", view.warnings());
    result.put("repairAttemptsRemaining", view.repairAttemptsRemaining());
    if (view.candidateId() != null && view.candidateVersion() > 0) {
      ModelReference ref =
          references.issue(
              lease,
              CANDIDATE_KIND,
              view.candidateId(),
              view.candidateVersion(),
              DocumentCandidates.referenceDigest(view));
      result.put(FIELD_CANDIDATE_REF, ref.ref());
      result.put(
          "verification",
          candidates.verification(lease, view.candidateId(), view.candidateVersion()));
    }
    ToolResultBlock output = ToolResultBlock.text(JsonUtils.toJson(result));
    if (!"ready".equals(view.status())) {
      output = output.withState(ToolResultState.ERROR);
    }
    return output.withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private ToolResultBlock track(ExecutionLease lease, ToolCallParam call, ToolResultBlock block) {
    if (block.getOutput().size() != 1
        || !(block.getOutput().getFirst() instanceof TextBlock text)) {
      return block;
    }
    Map<String, Object> result = new LinkedHashMap<>(JsonUtils.fromJson(text.getText(), Map.class));
    if (!NEEDS_CORRECTION.equals(result.get(FIELD_STATUS))
        || !(result.get(FIELD_CANDIDATE_REF) instanceof String ref)) {
      return block;
    }
    ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
    CorrectionEvidence evidence =
        candidates.correctionEvidence(lease, resolved.objectId(), resolved.version());
    if (evidence == null
        || !progress.observe(
            lease,
            "document",
            resolved.objectId(),
            evidence.sourceHash(),
            evidence.diagnosticsHash(),
            call.getToolUseBlock().getId())) {
      return block;
    }
    CandidateView stopped =
        candidates.stopAfterNoProgress(lease, resolved.objectId(), resolved.version());
    result.put(FIELD_STATUS, stopped.status());
    result.put(
        FIELD_ISSUES,
        stopped.issues().isEmpty() ? List.of(Map.of(FIELD_CODE, "no_progress")) : stopped.issues());
    result.put("repairAttemptsRemaining", 0);
    return ToolResultBlock.text(JsonUtils.toJson(result))
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  public CandidateDecision request(ExecutionLease lease, ToolUseBlock call) {
    Map<String, Object> input = call.getInput();
    if (input == null
        || !input.keySet().equals(Set.of(FIELD_CANDIDATE_REF))
        || !(input.get(FIELD_CANDIDATE_REF) instanceof String ref)
        || ref.isBlank()) {
      return candidates.rejectRequestV2(
          lease,
          call.getId(),
          input,
          new DraftIssue(
              INVALID_ARGUMENT, CANDIDATE_REF_PATH, "只传有效的 candidateRef。", null, Map.of()));
    }
    try {
      ModelReference reference = references.resolve(lease, ref, CANDIDATE_KIND);
      return candidates.request(
          lease, call.getId(), reference.objectId(), reference.version(), reference.digest());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.NOT_FOUND) {
        throw failure;
      }
      return candidates.rejectRequestV2(
          lease,
          call.getId(),
          input,
          new DraftIssue(
              "invalid_reference", CANDIDATE_REF_PATH, "引用不存在或不属于当前目标，请重新准备。", null, Map.of()));
    }
  }

  private ToolResultBlock error(ToolCallParam call, String code, String path, String message) {
    Map<String, String> issue = Map.of(FIELD_CODE, code, "path", path, "message", message);
    return ToolResultBlock.text(
            JsonUtils.toJson(Map.of(FIELD_STATUS, NEEDS_CORRECTION, FIELD_ISSUES, List.of(issue))))
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }
}
