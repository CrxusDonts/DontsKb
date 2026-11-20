package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateDecision;
import com.donts.backend.agent.application.content.dto.CandidateInspection;
import com.donts.backend.agent.application.content.dto.CandidateMode;
import com.donts.backend.agent.application.content.dto.CandidateSettlement;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.content.dto.CorrectionEvidence;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 统一的文章候选准备、检查、修正与审批请求工具实现；只有最终申请注册为 ASK/外部执行。 */
@Component
@RequiredArgsConstructor
public class CandidateTools {
  /** 诊断根路径指针。 */
  private static final String POINTER_ROOT = "/";

  /** 协议字段 candidateRef。 */
  private static final String FIELD_CANDIDATE_REF = "candidateRef";

  /** 协议字段 title。 */
  private static final String FIELD_TITLE = "title";

  /** 协议字段 format。 */
  private static final String FIELD_FORMAT = "format";

  /** 正文格式 markdown。 */
  private static final String FORMAT_MARKDOWN = "markdown";

  /** 视图或格式 native。 */
  private static final String VIEW_NATIVE = "native";

  /** 视图 summary。 */
  private static final String VIEW_SUMMARY = "summary";

  /** 协议字段 body。 */
  private static final String FIELD_BODY = "body";

  /** 协议字段 markdownSandboxPath（从沙箱工作区直接读取 Markdown 文件）。 */
  private static final String FIELD_MARKDOWN_SANDBOX_PATH = "markdownSandboxPath";

  /** 协议字段 parentBlockId。 */
  private static final String FIELD_PARENT_BLOCK_ID = "parentBlockId";

  /** 协议字段 beforeBlockId。 */
  private static final String FIELD_BEFORE_BLOCK_ID = "beforeBlockId";

  /** 沙箱 Markdown 块插入编辑操作类型。 */
  private static final String OP_INSERT_MARKDOWN_FROM_SANDBOX = "insert_markdown_from_sandbox";

  /** 沙箱 Markdown 字节上限 512 KiB。 */
  private static final int MAX_SANDBOX_MARKDOWN_BYTES = 512 * 1024;

  /** Markdown 中嵌入已准备作品的固定语法：![alt](dontskb-artifact:<ref>)。 */
  private static final Pattern ARTIFACT_EMBED_PATTERN =
      Pattern.compile("!\\[([^\\]]*)\\]\\(dontskb-artifact:([^)\\s]+)\\)");

  /** 原生根节点 doc。 */
  private static final String TYPE_DOC = "doc";

  /** 协议字段 artifactRef。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** JSON Schema 类型 string。 */
  private static final String TYPE_STRING = "string";

  /** 协议字段 content。 */
  private static final String FIELD_CONTENT = "content";

  /** 协议字段 text。 */
  private static final String FIELD_TEXT = "text";

  /** 协议字段 code。 */
  private static final String FIELD_CODE = "code";

  /** 协议字段 path。 */
  private static final String FIELD_PATH = "path";

  /** 协议字段 message。 */
  private static final String FIELD_MESSAGE = "message";

  /** 协议字段 status。 */
  private static final String FIELD_STATUS = "status";

  /** 协议字段 issues。 */
  private static final String FIELD_ISSUES = "issues";

  /** 需要模型自纠的响应状态。 */
  private static final String NEEDS_CORRECTION = "needs_correction";

  /** 协议字段 type。 */
  private static final String FIELD_TYPE = "type";

  /** JSON Schema 类型 object。 */
  private static final String TYPE_OBJECT = "object";

  /** 协议字段 operations。 */
  private static final String FIELD_OPERATIONS = "operations";

  /** 协议字段 view。 */
  private static final String FIELD_VIEW = "view";

  /** 协议字段 documentId。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 协议字段 baseRevision。 */
  private static final String FIELD_BASE_REVISION = "baseRevision";

  /** 放弃原因字段。 */
  private static final String FIELD_REASON = "reason";

  /** 剩余自动修复次数。 */
  private static final String FIELD_REPAIR_ATTEMPTS = "repairAttemptsRemaining";

  /** 诊断码：包含未定义字段。 */
  private static final String UNEXPECTED_FIELD = "unexpected_field";

  /** 诊断码：参数不合法。 */
  private static final String INVALID_ARGUMENT = "invalid_argument";

  /** 诊断码：引用已过期。 */
  private static final String STALE_REFERENCE = "stale_reference";

  /** 诊断码：引用无效。 */
  private static final String INVALID_REFERENCE = "invalid_reference";

  /** candidateRef 诊断指针。 */
  private static final String CANDIDATE_REF_PATH = "/candidateRef";

  /** 引用对象类型：文档候选。 */
  private static final String CANDIDATE_KIND = "candidate";

  /** 文章格式可选枚举。 */
  private static final List<String> FORMAT_ENUM = List.of(FORMAT_MARKDOWN, VIEW_NATIVE);

  /** 允许的候选新建字段集合（不含沙箱）。 */
  private static final Set<String> CREATE_FIELDS = Set.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY);

  /** 允许的候选新建字段集合（含沙箱）。 */
  private static final Set<String> CREATE_SANDBOX_FIELDS =
      Set.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY, FIELD_MARKDOWN_SANDBOX_PATH);

  /** 允许的候选检查字段集合。 */
  private static final Set<String> INSPECT_FIELDS = Set.of(FIELD_CANDIDATE_REF, FIELD_VIEW);

  /** 允许的候选放弃字段集合。 */
  private static final Set<String> DISCARD_FIELDS = Set.of(FIELD_CANDIDATE_REF, FIELD_REASON);

  /** 提供当前任务的文章能力查询与块读取工具。 */
  private final DocumentReadTools documentReadTools;

  /** 文档候选与结算状态管理。 */
  private final DocumentCandidates candidates;

  /** 不透明模型引用签发与解析。 */
  private final ModelReferences references;

  /** 会话及执行租约隔离。 */
  private final TaskFence fence;

  /** 阻塞工作线程隔离。 */
  private final Scheduler agentBlockingScheduler;

  /** 作品引用在候选正文中的解析与替换。 */
  private final ModelArtifactReferences artifactReferences;

  /** 同类诊断无进展阻断追踪。 */
  private final CorrectionProgress progress;

  /** 原始输入的持久幂等账本。 */
  private final ModelToolCalls calls;

  /** 装配完整文档读写与候选流转工具箱。 */
  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active) {
    return toolkit(lease, active, null);
  }

  /** 装配支持从沙箱直接读取 Markdown 文件的完整文档工具箱。 */
  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active, ManagedSandbox sandbox) {
    Toolkit toolkit = documentReadTools.toolkit(lease, active);
    toolkit.registerTool(
        new SchemaOnlyTool(
            AgentToolNames.APPLY_DOCUMENT_CANDIDATE,
            "向用户展示审批卡片，请求确认精确候选。用户要求确认后保存时也必须调用；首次调用只暂停请求确认，不提前保存。用户批准恢复后 status=applied 和正式回执才表示已保存；不得重复派发。",
            ToolSchemas.object(
                Map.of(FIELD_CANDIDATE_REF, ToolSchemas.string()), List.of(FIELD_CANDIDATE_REF))));
    registerCreateTool(toolkit, lease, active, sandbox);
    registerReviseTool(toolkit, lease, active, sandbox);
    registerInspectTool(toolkit, lease, active);
    registerEditTool(toolkit, lease, active, sandbox);
    registerDiscardTool(toolkit, lease, active);
    return toolkit;
  }

  /** 返回本任务内由系统校验否决的审批调用决策。 */
  public Map<String, String> systemDecisions(ExecutionLease lease) {
    return candidates.systemDecisions(lease);
  }

  /** 查询当前任务下的文章候选结算状态。 */
  public CandidateSettlement settlement(ExecutionLease lease) {
    return candidates.settlement(lease);
  }

  /** 校验当前任务下全部文档候选已结算完毕。 */
  public void requireSettled(ExecutionLease lease) {
    candidates.requireSettled(lease);
  }

  /** 校验并接收 `apply_document_candidate` 正式审批请求。 */
  public CandidateDecision request(ExecutionLease lease, ToolUseBlock call) {
    Map<String, Object> input = call.getInput();
    if (input == null
        || !input.keySet().equals(Set.of(FIELD_CANDIDATE_REF))
        || !(input.get(FIELD_CANDIDATE_REF) instanceof String ref)
        || ref.isBlank()) {
      DraftIssue issue =
          new DraftIssue(
              INVALID_ARGUMENT, CANDIDATE_REF_PATH, "只传有效的 candidateRef。", null, Map.of());
      return candidates.rejectRequestV2(lease, call.getId(), input, issue);
    }
    try {
      ModelReference reference = references.resolve(lease, ref, CANDIDATE_KIND);
      return candidates.request(
          lease, call.getId(), reference.objectId(), reference.version(), reference.digest());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.NOT_FOUND) {
        throw failure;
      }
      DraftIssue issue =
          new DraftIssue(
              INVALID_REFERENCE, CANDIDATE_REF_PATH, "引用不存在或不属于当前目标，请重新准备。", null, Map.of());
      return candidates.rejectRequestV2(lease, call.getId(), input, issue);
    }
  }

  private void registerCreateTool(
      Toolkit toolkit, ExecutionLease lease, BooleanSupplier active, ManagedSandbox sandbox) {
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_TITLE, ToolSchemas.string());
    properties.put(FIELD_FORMAT, ToolSchemas.stringEnum(FORMAT_ENUM));
    properties.put(FIELD_BODY, Map.of(FIELD_TYPE, List.of(TYPE_STRING, TYPE_OBJECT)));
    if (sandbox != null) {
      properties.put(FIELD_MARKDOWN_SANDBOX_PATH, ToolSchemas.string());
    }
    List<String> required =
        sandbox != null
            ? List.of(FIELD_TITLE, FIELD_FORMAT)
            : List.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY);
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.PREPARE_DOCUMENT_CREATE)
            .description(
                "准备新文章，不保存；标题与格式必填，正文通过 body 或 markdownSandboxPath（仅 format=markdown 时，直接读取沙箱文件并支持 ![alt](dontskb-artifact:<ref>) 嵌入图表/图片/HTML）恰选其一。dontskb-material引用只用于聊天，不能写入文章正文。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(properties, required));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> create(lease, active, sandbox, call))
                .map(block -> track(lease, call, block))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerReviseTool(
      Toolkit toolkit, ExecutionLease lease, BooleanSupplier active, ManagedSandbox sandbox) {
    Map<String, Object> revise = new LinkedHashMap<>();
    revise.put(FIELD_CANDIDATE_REF, ToolSchemas.string());
    revise.put(FIELD_TITLE, ToolSchemas.string());
    revise.put(FIELD_FORMAT, ToolSchemas.stringEnum(FORMAT_ENUM));
    revise.put(FIELD_BODY, Map.of(FIELD_TYPE, List.of(TYPE_STRING, TYPE_OBJECT)));
    if (sandbox != null) {
      revise.put(FIELD_MARKDOWN_SANDBOX_PATH, ToolSchemas.string());
    }
    revise.put(FIELD_OPERATIONS, ToolSchemas.array(operationSchema(sandbox != null), 100));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.REVISE_DOCUMENT_CANDIDATE)
            .description("用完整替换输入修正精确候选，不更改目标。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(revise, List.of(FIELD_CANDIDATE_REF)));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> revise(lease, active, sandbox, call, revise.keySet()))
                .map(block -> track(lease, call, block))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerInspectTool(Toolkit toolkit, ExecutionLease lease, BooleanSupplier active) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.INSPECT_DOCUMENT_CANDIDATE)
            .description("准备结果已含summary校验回执；回执省略正文或变化范围时直接view=native核对精确候选，不先重复读summary。")
            .readOnly(true)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    Map.of(
                        FIELD_CANDIDATE_REF,
                        ToolSchemas.string(),
                        FIELD_VIEW,
                        ToolSchemas.stringEnum(List.of(VIEW_SUMMARY, VIEW_NATIVE))),
                    List.of(FIELD_CANDIDATE_REF)));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> inspect(lease, active, call))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerEditTool(
      Toolkit toolkit, ExecutionLease lease, BooleanSupplier active, ManagedSandbox sandbox) {
    Map<String, Object> edit = new LinkedHashMap<>();
    edit.put(FIELD_DOCUMENT_ID, ToolSchemas.string());
    edit.put(FIELD_BASE_REVISION, ToolSchemas.integerMin(1));
    edit.put(FIELD_TITLE, ToolSchemas.string());
    edit.put(FIELD_OPERATIONS, ToolSchemas.array(operationSchema(sandbox != null), 100));
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.PREPARE_DOCUMENT_EDIT)
            .description("基于已读修订准备结构化文档修改。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    edit, List.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_OPERATIONS)));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> edit(lease, active, sandbox, call, edit.keySet()))
                .map(block -> track(lease, call, block))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerDiscardTool(Toolkit toolkit, ExecutionLease lease, BooleanSupplier active) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(AgentToolNames.DISCARD_DOCUMENT_CANDIDATE)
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
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.fromCallable(() -> discard(lease, active, call))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private ToolResultBlock discard(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call) {
    authorizeActive(active);
    return fence.fenced(
        lease,
        () -> {
          Map<String, Object> input = call.getInput();
          if (!isValidDiscardInput(input)) {
            return error(call, INVALID_ARGUMENT, POINTER_ROOT, "提供候选引用和放弃原因。");
          }
          String ref = (String) input.get(FIELD_CANDIDATE_REF);
          String reason = (String) input.get(FIELD_REASON);
          try {
            calls.claim(
                lease, call.getToolUseBlock().getId(), call.getToolUseBlock().getName(), input);
            ModelReference reference = references.resolve(lease, ref, CANDIDATE_KIND);
            CandidateView result =
                candidates.discard(lease, call.getToolUseBlock().getId(), reference, reason);
            String encoded =
                JsonUtils.toJson(
                    Map.of(
                        FIELD_STATUS,
                        result.status(),
                        FIELD_CANDIDATE_REF,
                        ref,
                        FIELD_REASON,
                        reason));
            return ToolResultBlock.text(encoded)
                .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
          } catch (BusinessException failure) {
            if (!isCandidateRefError(failure)) {
              throw failure;
            }
            return error(call, "cannot_discard", CANDIDATE_REF_PATH, "候选已提交、引用无效或不可放弃。");
          }
        });
  }

  private static boolean isValidDiscardInput(Map<String, Object> input) {
    return input != null
        && input.keySet().equals(DISCARD_FIELDS)
        && input.get(FIELD_CANDIDATE_REF) instanceof String ref
        && !ref.isBlank()
        && input.get(FIELD_REASON) instanceof String reason
        && !reason.isBlank();
  }

  private static Map<String, Object> operationSchema(boolean hasSandbox) {
    List<String> opTypes =
        new ArrayList<>(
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
                "replace_artifact"));
    if (hasSandbox) {
      opTypes.add(OP_INSERT_MARKDOWN_FROM_SANDBOX);
    }
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_TYPE, ToolSchemas.stringEnum(opTypes));
    properties.put("blockId", ToolSchemas.string());
    properties.put("blockIds", ToolSchemas.array(ToolSchemas.string(), 100));
    properties.put(FIELD_PARENT_BLOCK_ID, ToolSchemas.string());
    properties.put(FIELD_BEFORE_BLOCK_ID, ToolSchemas.string());
    properties.put("nodes", ToolSchemas.array(ToolSchemas.openObject(), 100));
    properties.put("node", ToolSchemas.openObject());
    properties.put(FIELD_CONTENT, ToolSchemas.array(ToolSchemas.openObject(), 100));
    properties.put("attributes", ToolSchemas.openObject());
    properties.put(FIELD_TEXT, ToolSchemas.string());
    properties.put("replacement", ToolSchemas.string());
    properties.put("expectedOccurrences", ToolSchemas.integerMin(1));
    properties.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    if (hasSandbox) {
      properties.put(FIELD_MARKDOWN_SANDBOX_PATH, ToolSchemas.string());
    }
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
      ExecutionLease lease,
      BooleanSupplier active,
      ManagedSandbox sandbox,
      ToolCallParam call,
      Set<String> fields) {
    authorizeActive(active);
    ToolResultBlock replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    ToolResultBlock invalid = validateEditInput(call, fields);
    if (invalid != null) {
      return invalid;
    }
    Map<String, Object> input = call.getInput();
    Object expandedOps;
    try {
      expandedOps = expandSandboxOperations(sandbox, input.get(FIELD_OPERATIONS));
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(call, failure);
    }
    String id = (String) input.get(FIELD_DOCUMENT_ID);
    Number revision = (Number) input.get(FIELD_BASE_REVISION);
    return fence.fenced(
        lease,
        () -> {
          try {
            CandidateCommand command =
                CandidateCommand.builder()
                    .mode(CandidateMode.EDIT)
                    .documentId(id)
                    .baseRevision(revision.longValue())
                    .title((String) input.get(FIELD_TITLE))
                    .operations(artifactReferences.resolve(lease, expandedOps))
                    .build();
            CandidateView view =
                candidates.prepareV2(lease, call.getToolUseBlock().getId(), command);
            return output(lease, call, view);
          } catch (ArtifactSourceException failure) {
            return fromArtifactIssue(call, failure);
          }
        });
  }

  private ToolResultBlock validateEditInput(ToolCallParam call, Set<String> fields) {
    Map<String, Object> input = call.getInput();
    if (input == null || !fields.containsAll(input.keySet())) {
      return error(call, UNEXPECTED_FIELD, POINTER_ROOT, "仅填写文档、修订、标题和操作。");
    }
    if (!isValidEditPayload(input)) {
      return error(call, INVALID_ARGUMENT, POINTER_ROOT, "提供已读文档、修订及操作数组。");
    }
    return null;
  }

  private static boolean isValidEditPayload(Map<String, Object> input) {
    boolean validTitle =
        !input.containsKey(FIELD_TITLE) || input.get(FIELD_TITLE) instanceof String;
    return input.get(FIELD_DOCUMENT_ID) instanceof String id
        && !id.isBlank()
        && input.get(FIELD_BASE_REVISION) instanceof Number revision
        && revision.longValue() >= 1
        && revision.doubleValue() == revision.longValue()
        && input.get(FIELD_OPERATIONS) instanceof List<?>
        && validTitle;
  }

  private ToolResultBlock inspect(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call) {
    authorizeActive(active);
    return fence.fenced(
        lease,
        () -> {
          Map<String, Object> input = call.getInput();
          if (!isValidInspectInput(input)) {
            return error(call, INVALID_ARGUMENT, CANDIDATE_REF_PATH, "提供引用和合法视图。");
          }
          String ref = (String) input.get(FIELD_CANDIDATE_REF);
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
            if (json.getBytes(StandardCharsets.UTF_8).length > 65536) {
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

  private static boolean isValidInspectInput(Map<String, Object> input) {
    boolean validView =
        !input.containsKey(FIELD_VIEW)
            || Set.of(VIEW_SUMMARY, VIEW_NATIVE).contains(input.get(FIELD_VIEW));
    return input != null
        && INSPECT_FIELDS.containsAll(input.keySet())
        && input.get(FIELD_CANDIDATE_REF) instanceof String ref
        && !ref.isBlank()
        && validView;
  }

  private ToolResultBlock revise(
      ExecutionLease lease,
      BooleanSupplier active,
      ManagedSandbox sandbox,
      ToolCallParam call,
      Set<String> allowed) {
    authorizeActive(active);
    ToolResultBlock replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    ToolResultBlock validationError = validateReviseInput(call, allowed);
    if (validationError != null) {
      return validationError;
    }
    Map<String, Object> input = call.getInput();
    String ref = (String) input.get(FIELD_CANDIDATE_REF);
    ResolvedBody resolvedBody;
    Object expandedOps;
    try {
      resolvedBody = resolveBodyInput(sandbox, (String) input.get(FIELD_FORMAT), input);
      expandedOps = expandSandboxOperations(sandbox, input.get(FIELD_OPERATIONS));
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(call, failure);
    }
    return fence.fenced(
        lease, () -> executeRevise(lease, call, input, ref, resolvedBody, expandedOps));
  }

  private ToolResultBlock validateReviseInput(ToolCallParam call, Set<String> allowed) {
    Map<String, Object> input = call.getInput();
    if (input == null) {
      return error(call, INVALID_ARGUMENT, POINTER_ROOT, "参数必须是对象。");
    }
    for (String key : input.keySet()) {
      if (!allowed.contains(key)) {
        return error(call, UNEXPECTED_FIELD, POINTER_ROOT + key, "删除未知字段。");
      }
    }
    if (!(input.get(FIELD_CANDIDATE_REF) instanceof String ref) || ref.isBlank()) {
      return error(call, INVALID_ARGUMENT, CANDIDATE_REF_PATH, "提供服务端返回的引用。");
    }
    if (input.containsKey(FIELD_MARKDOWN_SANDBOX_PATH)) {
      if (input.containsKey(FIELD_BODY)
          || !FORMAT_MARKDOWN.equals(input.get(FIELD_FORMAT))
          || !(input.get(FIELD_MARKDOWN_SANDBOX_PATH) instanceof String path)
          || path.isBlank()) {
        return error(
            call,
            INVALID_ARGUMENT,
            "/" + FIELD_MARKDOWN_SANDBOX_PATH,
            "markdownSandboxPath 仅用于 format=markdown 且不可与 body 同传。");
      }
      return null;
    }
    return bodyError(call, input);
  }

  private ToolResultBlock executeRevise(
      ExecutionLease lease,
      ToolCallParam call,
      Map<String, Object> input,
      String ref,
      ResolvedBody resolvedBody,
      Object expandedOps) {
    try {
      ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
      CandidateCommand replacement =
          CandidateCommand.builder()
              .title((String) input.get(FIELD_TITLE))
              .format(resolvedBody.format())
              .body(artifactReferences.resolve(lease, resolvedBody.body()))
              .operations(artifactReferences.resolve(lease, expandedOps))
              .build();
      CandidateView view =
          candidates.revise(lease, call.getToolUseBlock().getId(), resolved, replacement);
      return output(lease, call, view);
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(call, failure);
    } catch (BusinessException failure) {
      if (!isCandidateRefError(failure)) {
        throw failure;
      }
      return error(
          call,
          failure.getCode() == ErrorCode.OPERATION_CONFLICT ? STALE_REFERENCE : INVALID_REFERENCE,
          CANDIDATE_REF_PATH,
          "引用无效或已过期，请重新读取当前目标。");
    }
  }

  private ToolResultBlock create(
      ExecutionLease lease, BooleanSupplier active, ManagedSandbox sandbox, ToolCallParam call) {
    authorizeActive(active);
    ToolResultBlock replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    ToolResultBlock validationError = validateCreateInput(call, sandbox != null);
    if (validationError != null) {
      return validationError;
    }
    Map<String, Object> input = call.getInput();
    String title = (String) input.get(FIELD_TITLE);
    String format = (String) input.get(FIELD_FORMAT);
    ResolvedBody resolvedBody;
    try {
      resolvedBody = resolveBodyInput(sandbox, format, input);
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(call, failure);
    }
    return fence.fenced(
        lease,
        () -> {
          try {
            CandidateCommand command =
                CandidateCommand.builder()
                    .mode(CandidateMode.CREATE)
                    .title(title)
                    .format(resolvedBody.format())
                    .body(artifactReferences.resolve(lease, resolvedBody.body()))
                    .build();
            CandidateView view =
                candidates.prepareV2(lease, call.getToolUseBlock().getId(), command);
            return output(lease, call, view);
          } catch (ArtifactSourceException failure) {
            return fromArtifactIssue(call, failure);
          }
        });
  }

  private ToolResultBlock validateCreateInput(ToolCallParam call, boolean hasSandbox) {
    Map<String, Object> input = call.getInput();
    Set<String> allowed = hasSandbox ? CREATE_SANDBOX_FIELDS : CREATE_FIELDS;
    if (input != null) {
      for (String key : input.keySet()) {
        if (!allowed.contains(key)) {
          return error(call, UNEXPECTED_FIELD, POINTER_ROOT + key, "删除该字段，仅填写标题、格式和正文。");
        }
      }
    }
    if (!isValidCreateFields(input, hasSandbox)) {
      return error(
          call,
          INVALID_ARGUMENT,
          POINTER_ROOT,
          hasSandbox
              ? "填写 title、format，并恰好提供 body 或 markdownSandboxPath（仅 markdown）之一。"
              : "填写 title、format 和对应格式的 body。");
    }
    if (input.containsKey(FIELD_MARKDOWN_SANDBOX_PATH)) {
      if (!FORMAT_MARKDOWN.equals(input.get(FIELD_FORMAT))
          || !(input.get(FIELD_MARKDOWN_SANDBOX_PATH) instanceof String path)
          || path.isBlank()) {
        return error(
            call,
            INVALID_ARGUMENT,
            "/" + FIELD_MARKDOWN_SANDBOX_PATH,
            "markdownSandboxPath 仅用于 format=markdown 且不能为空。");
      }
      return null;
    }
    return bodyError(call, input);
  }

  private static boolean isValidCreateFields(Map<String, Object> input, boolean hasSandbox) {
    if (input == null
        || !(input.get(FIELD_TITLE) instanceof String title)
        || title.isBlank()
        || !(input.get(FIELD_FORMAT) instanceof String format)
        || !Set.of(FORMAT_MARKDOWN, VIEW_NATIVE).contains(format)) {
      return false;
    }
    boolean hasBody = input.containsKey(FIELD_BODY);
    boolean hasSandboxPath = hasSandbox && input.containsKey(FIELD_MARKDOWN_SANDBOX_PATH);
    return hasBody != hasSandboxPath;
  }

  private ResolvedBody resolveBodyInput(
      ManagedSandbox sandbox, String format, Map<String, Object> input) {
    String sandboxPath =
        input.get(FIELD_MARKDOWN_SANDBOX_PATH) instanceof String path ? path : null;
    if (sandboxPath != null) {
      String markdown = readSandboxMarkdown(sandbox, sandboxPath);
      return compileMarkdownBody(markdown);
    }
    Object rawBody = input.get(FIELD_BODY);
    if (FORMAT_MARKDOWN.equals(format) && rawBody instanceof String markdown) {
      return compileMarkdownBody(markdown);
    }
    return new ResolvedBody(format, rawBody);
  }

  private ResolvedBody compileMarkdownBody(String markdown) {
    if (!ARTIFACT_EMBED_PATTERN.matcher(markdown).find()) {
      return new ResolvedBody(FORMAT_MARKDOWN, markdown);
    }
    List<Map<String, Object>> nodes = compileMarkdownWithArtifacts(markdown);
    Map<String, Object> doc = Map.of(FIELD_TYPE, TYPE_DOC, FIELD_CONTENT, nodes);
    return new ResolvedBody(VIEW_NATIVE, doc);
  }

  private List<Map<String, Object>> compileMarkdownWithArtifacts(String markdown) {
    List<Map<String, Object>> nodes = new ArrayList<>();
    Matcher matcher = ARTIFACT_EMBED_PATTERN.matcher(markdown);
    int cursor = 0;
    while (matcher.find()) {
      String before = markdown.substring(cursor, matcher.start());
      if (!before.isBlank()) {
        nodes.addAll(candidates.parseMarkdownNodes(before));
      }
      String alt = matcher.group(1);
      String ref = matcher.group(2);
      Map<String, Object> placeholder = new LinkedHashMap<>();
      placeholder.put(FIELD_TYPE, "artifact");
      placeholder.put(FIELD_ARTIFACT_REF, ref);
      if (alt != null && !alt.isBlank()) {
        placeholder.put("attrs", Map.of("alt", alt));
      }
      nodes.add(placeholder);
      cursor = matcher.end();
    }
    String tail = markdown.substring(cursor);
    if (!tail.isBlank()) {
      nodes.addAll(candidates.parseMarkdownNodes(tail));
    }
    return List.copyOf(nodes);
  }

  private Object expandSandboxOperations(ManagedSandbox sandbox, Object rawOperations) {
    if (!(rawOperations instanceof List<?> list)) {
      return rawOperations;
    }
    List<Object> result = new ArrayList<>(list.size());
    for (Object item : list) {
      if (item instanceof Map<?, ?> map
          && OP_INSERT_MARKDOWN_FROM_SANDBOX.equals(map.get(FIELD_TYPE))) {
        Object pathObj = map.get(FIELD_MARKDOWN_SANDBOX_PATH);
        if (!(pathObj instanceof String path) || path.isBlank()) {
          throw new ArtifactSourceException(
              new DraftIssue(
                  INVALID_ARGUMENT,
                  "/operations",
                  "insert_markdown_from_sandbox 需要非空 markdownSandboxPath。",
                  null,
                  Map.of()));
        }
        String markdown = readSandboxMarkdown(sandbox, path);
        List<Map<String, Object>> nodes = compileMarkdownWithArtifacts(markdown);
        Map<String, Object> insert = new LinkedHashMap<>();
        insert.put(FIELD_TYPE, "insert_blocks");
        if (map.get(FIELD_PARENT_BLOCK_ID) != null) {
          insert.put(FIELD_PARENT_BLOCK_ID, map.get(FIELD_PARENT_BLOCK_ID));
        }
        if (map.get(FIELD_BEFORE_BLOCK_ID) != null) {
          insert.put(FIELD_BEFORE_BLOCK_ID, map.get(FIELD_BEFORE_BLOCK_ID));
        }
        insert.put("nodes", nodes);
        result.add(insert);
      } else {
        result.add(item);
      }
    }
    return List.copyOf(result);
  }

  private String readSandboxMarkdown(ManagedSandbox sandbox, String sandboxPath) {
    if (sandbox == null) {
      throw new ArtifactSourceException(
          new DraftIssue(
              "dependency_unavailable",
              "/" + FIELD_MARKDOWN_SANDBOX_PATH,
              "当前任务未启用沙箱，无法读取 markdownSandboxPath。",
              null,
              Map.of()));
    }
    try {
      byte[] bytes = sandbox.downloadFile(sandboxPath);
      if (bytes == null || bytes.length == 0) {
        throw new ArtifactSourceException(
            new DraftIssue(
                INVALID_ARGUMENT,
                "/" + FIELD_MARKDOWN_SANDBOX_PATH,
                "指定的沙箱 Markdown 文件为空或不存在。",
                null,
                Map.of()));
      }
      if (bytes.length > MAX_SANDBOX_MARKDOWN_BYTES) {
        throw new ArtifactSourceException(
            new DraftIssue(
                "payload_too_large",
                "/" + FIELD_MARKDOWN_SANDBOX_PATH,
                "沙箱 Markdown 文件超过 512 KiB 上限。",
                null,
                Map.of()));
      }
      return new String(bytes, StandardCharsets.UTF_8);
    } catch (ArtifactSourceException invalid) {
      throw invalid;
    } catch (SandboxFailure failed) {
      if (SandboxFailureCode.findByCode(failed.getCode())
          .filter(SandboxFailureCode::isFatal)
          .isPresent()) {
        sandbox.recordFatal(failed);
        throw failed;
      }
      throw new ArtifactSourceException(
          new DraftIssue(
              INVALID_ARGUMENT,
              "/" + FIELD_MARKDOWN_SANDBOX_PATH,
              "无法读取指定的沙箱 Markdown 文件，请确认路径正确。",
              null,
              Map.of()));
    } catch (BusinessException business) {
      throw business;
    } catch (Exception failed) {
      throw new ArtifactSourceException(
          new DraftIssue(
              INVALID_ARGUMENT,
              "/" + FIELD_MARKDOWN_SANDBOX_PATH,
              "无法读取指定的沙箱 Markdown 文件。",
              null,
              Map.of()));
    }
  }

  /**
   * 解析沙箱或内联 Markdown 后的最终格式与正文载荷。
   *
   * @param format 最终候选格式（markdown 或 native）
   * @param body 最终正文对象或字符串
   */
  private record ResolvedBody(String format, Object body) {}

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
    Map<String, Object> issue = buildBodyIssue((String) format, body);
    String encoded =
        JsonUtils.toJson(Map.of(FIELD_STATUS, NEEDS_CORRECTION, FIELD_ISSUES, List.of(issue)));
    return ToolResultBlock.text(encoded)
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private Map<String, Object> buildBodyIssue(String format, Object body) {
    Map<String, Object> issue = new LinkedHashMap<>();
    issue.put(FIELD_CODE, INVALID_ARGUMENT);
    issue.put(FIELD_PATH, "/body");
    issue.put(
        FIELD_MESSAGE,
        FORMAT_MARKDOWN.equals(format)
            ? "Markdown 正文必须是字符串。"
            : "原生正文必须是 doc 对象。可以使用服务端返回的 artifactRef。 ");
    issue.put("expected", FORMAT_MARKDOWN.equals(format) ? TYPE_STRING : "native doc object");
    issue.put("actual", actualType(body));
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
    return issue;
  }

  private static String actualType(Object body) {
    if (body == null) {
      return "null";
    }
    if (body instanceof String) {
      return TYPE_STRING;
    }
    if (body instanceof Map<?, ?>) {
      return TYPE_OBJECT;
    }
    if (body instanceof List<?>) {
      return "array";
    }
    if (body instanceof Boolean) {
      return "boolean";
    }
    return body instanceof Number ? "number" : "unknown";
  }

  private ToolResultBlock replay(ExecutionLease lease, ToolCallParam call) {
    try {
      calls.claim(
          lease, call.getToolUseBlock().getId(), call.getToolUseBlock().getName(), call.getInput());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
        throw failure;
      }
      return error(call, "call_conflict", POINTER_ROOT, "同一调用标识已用于不同输入。");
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
    result.put(FIELD_REPAIR_ATTEMPTS, view.repairAttemptsRemaining());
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
    result.put(FIELD_REPAIR_ATTEMPTS, 0);
    return ToolResultBlock.text(JsonUtils.toJson(result))
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private ToolResultBlock fromArtifactIssue(ToolCallParam call, ArtifactSourceException failure) {
    return error(
        call, failure.getIssue().code(), failure.getIssue().path(), failure.getIssue().message());
  }

  private ToolResultBlock error(ToolCallParam call, String code, String path, String message) {
    Map<String, String> issue = Map.of(FIELD_CODE, code, FIELD_PATH, path, FIELD_MESSAGE, message);
    String encoded =
        JsonUtils.toJson(Map.of(FIELD_STATUS, NEEDS_CORRECTION, FIELD_ISSUES, List.of(issue)));
    return ToolResultBlock.text(encoded)
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private static boolean isCandidateRefError(BusinessException failure) {
    return failure.getCode() == ErrorCode.NOT_FOUND
        || failure.getCode() == ErrorCode.OPERATION_CONFLICT
        || failure.getCode() == ErrorCode.INVALID_INPUT;
  }

  private static void authorizeActive(BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
  }
}
