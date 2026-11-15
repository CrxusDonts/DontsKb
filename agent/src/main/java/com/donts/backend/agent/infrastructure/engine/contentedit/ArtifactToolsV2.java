package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 按受理时冻结的 v2 快照装配引用工具，复用实际渲染图片和分页。 */
@Component
@RequiredArgsConstructor
public class ArtifactToolsV2 {
  /** 协议字段 PREPARE。 */
  private static final String PREPARE = "prepare_document_artifact";

  /** v2 作品修正工具名。 */
  private static final String REVISE = "revise_document_artifact";

  /** 协议字段 INSPECT。 */
  private static final String INSPECT = "inspect_document_artifact";

  /** 协议字段 FIELD_KIND。 */
  private static final String FIELD_KIND = "kind";

  /** 协议字段 FIELD_ARTIFACT_REF。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** 协议字段 ARTIFACT_REF_PATH。 */
  private static final String ARTIFACT_REF_PATH = "/artifactRef";

  /** 协议字段 ARTIFACT_KIND。 */
  private static final String ARTIFACT_KIND = "artifact";

  /** 协议字段 FIELD_ARTIFACT_ID。 */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /** 协议字段 FIELD_STATUS。 */
  private static final String FIELD_STATUS = "status";

  /** 放弃原因字段。 */
  private static final String FIELD_REASON = "reason";

  /** 参数不合法诊断。 */
  private static final String INVALID_ARGUMENT = "invalid_argument";

  /** 执行作品准备、检查和图源读取的公共校验。 */
  private final ArtifactTools artifactTools;

  /** 协作依赖 references。 */
  private final ModelReferences references;

  /** 协作依赖 artifacts。 */
  private final DocumentArtifacts artifacts;

  /** 协作依赖 agentBlockingScheduler。 */
  private final Scheduler agentBlockingScheduler;

  /** 协作依赖 progress。 */
  private final CorrectionProgress progress;

  /** 原始输入的持久幂等账本。 */
  private final ModelToolCalls calls;

  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active, Set<String> kinds) {
    Toolkit toolkit = new Toolkit();
    toolkit.registerAgentTool(
        artifactTools.executionTool(lease, active, kinds, ArtifactTool.SOURCE));
    AgentTool prepare = artifactTools.executionTool(lease, active, kinds, ArtifactTool.PREPARE);
    AgentTool inspect = artifactTools.executionTool(lease, active, kinds, ArtifactTool.INSPECT);
    Map<String, Object> create = new LinkedHashMap<>();
    create.put(FIELD_KIND, ToolSchemas.stringEnum(kinds.stream().sorted().toList()));
    create.put("source", ToolSchemas.stringMax(50000));
    create.put("sourceMaterialId", ToolSchemas.string());
    create.put("externalResources", ToolSchemas.bool());
    create.put("title", ToolSchemas.string());
    register(toolkit, lease, PREPARE, create, List.of(FIELD_KIND), prepare);
    Map<String, Object> revise = new LinkedHashMap<>(create);
    revise.remove(FIELD_KIND);
    revise.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    register(toolkit, lease, REVISE, revise, List.of(FIELD_ARTIFACT_REF), prepare);
    Map<String, Object> view = new LinkedHashMap<>();
    view.put(FIELD_ARTIFACT_REF, ToolSchemas.string());
    view.put("view", ToolSchemas.stringEnum(List.of("summary", "source", "preview")));
    view.put("cursor", ToolSchemas.string());
    view.put("page", ToolSchemas.integerMin(1));
    register(toolkit, lease, INSPECT, view, List.of(FIELD_ARTIFACT_REF), inspect);
    ToolBase.Builder discard =
        ToolBase.builder()
            .name("discard_document_artifact")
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
    return toolkit;
  }

  private ToolResultBlock discard(
      ExecutionLease lease, BooleanSupplier active, ToolCallParam call) {
    if (!active.getAsBoolean()) {
      throw new java.util.concurrent.CancellationException();
    }
    Map<String, Object> input = call.getInput();
    if (input == null
        || !input.keySet().equals(Set.of(FIELD_ARTIFACT_REF, FIELD_REASON))
        || !(input.get(FIELD_ARTIFACT_REF) instanceof String ref)
        || ref.isBlank()
        || !(input.get(FIELD_REASON) instanceof String reason)
        || reason.isBlank()) {
      return error(call, INVALID_ARGUMENT, "/");
    }
    try {
      calls.claim(lease, call.getToolUseBlock().getId(), call.getToolUseBlock().getName(), input);
      ModelReference reference = references.resolve(lease, ref, ARTIFACT_KIND);
      DocumentArtifact abandoned =
          artifacts.discard(lease, call.getToolUseBlock().getId(), reference, reason);
      if (!active.getAsBoolean()) {
        throw new java.util.concurrent.CancellationException();
      }
      return ToolResultBlock.text(
              JsonUtils.toJson(
                  Map.of(
                      FIELD_STATUS,
                      abandoned.state().getCode(),
                      FIELD_ARTIFACT_REF,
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
      return error(call, "cannot_discard", ARTIFACT_REF_PATH);
    }
  }

  private void register(
      Toolkit toolkit,
      ExecutionLease lease,
      String name,
      Map<String, Object> fields,
      List<String> required,
      AgentTool delegate) {
    ToolBase.Builder definition =
        ToolBase.builder()
            .name(name)
            .description("使用当前任务的精确作品版本。")
            .readOnly(name.startsWith("inspect"))
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(fields, required));
    toolkit.registerTool(
        new ToolBase(definition) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam call) {
            return Mono.defer(
                    () -> {
                      if (!name.equals(INSPECT)) {
                        try {
                          calls.claim(lease, call.getToolUseBlock().getId(), name, call.getInput());
                        } catch (BusinessException failure) {
                          if (failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
                            throw failure;
                          }
                          return Mono.just(error(call, "call_conflict", "/"));
                        }
                      }
                      Map<String, Object> input = call.getInput();
                      if (input == null) {
                        return Mono.just(error(call, INVALID_ARGUMENT, "/"));
                      }
                      for (String key : input.keySet()) {
                        if (!fields.containsKey(key)) {
                          return Mono.just(error(call, "unexpected_field", "/" + key));
                        }
                      }
                      Map<String, Object> translated = new LinkedHashMap<>(input);
                      if (!name.equals(PREPARE)) {
                        if (!(translated.remove(FIELD_ARTIFACT_REF) instanceof String ref)
                            || ref.isBlank()) {
                          return Mono.just(error(call, INVALID_ARGUMENT, ARTIFACT_REF_PATH));
                        }
                        try {
                          ModelReference resolved = references.resolve(lease, ref, ARTIFACT_KIND);
                          DocumentArtifact current = artifacts.inspect(lease, resolved.objectId());
                          String digest =
                              current.sourceHash() == null
                                  ? current.inputHash()
                                  : current.sourceHash();
                          Optional<DocumentArtifact> replay =
                              name.equals(REVISE)
                                  ? artifacts.recordedV2(lease, call.getToolUseBlock().getId())
                                  : Optional.empty();
                          if (replay.isPresent()
                              && !replay.get().id().equals(resolved.objectId())) {
                            return Mono.just(error(call, "call_conflict", ARTIFACT_REF_PATH));
                          }
                          if (replay.isEmpty()
                              && (current.version() != resolved.version()
                                  || !Objects.equals(digest, resolved.digest()))) {
                            return Mono.just(error(call, "stale_reference", ARTIFACT_REF_PATH));
                          }
                          translated.put(FIELD_ARTIFACT_ID, current.id());
                          if (name.equals(REVISE)) {
                            translated.put("expectedVersion", resolved.version());
                            translated.put(FIELD_KIND, current.kind().getCode());
                          }
                        } catch (BusinessException failure) {
                          if (failure.getCode() != ErrorCode.NOT_FOUND) {
                            throw failure;
                          }
                          return Mono.just(error(call, "invalid_reference", ARTIFACT_REF_PATH));
                        }
                      }
                      ToolCallParam mapped =
                          ToolCallParam.builder()
                              .toolUseBlock(call.getToolUseBlock())
                              .input(translated)
                              .build();
                      return delegate
                          .callAsync(mapped)
                          .map(output -> translate(lease, call, output));
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private ToolResultBlock translate(
      ExecutionLease lease, ToolCallParam call, ToolResultBlock output) {
    List<ContentBlock> blocks = new ArrayList<>();
    boolean stopped = false;
    for (ContentBlock block : output.getOutput()) {
      if (!(block instanceof TextBlock text)) {
        blocks.add(block);
        continue;
      }
      Map<String, Object> data;
      try {
        data = new LinkedHashMap<>(JsonUtils.fromJson(text.getText(), Map.class));
      } catch (RuntimeException ignored) {
        blocks.add(block);
        continue;
      }
      if (data.get(FIELD_ARTIFACT_ID) instanceof String id
          && data.get("artifactVersion") instanceof Number version) {
        String digest = (String) data.get("sourceHash");
        if (digest == null) {
          digest = artifacts.inspect(lease, id).inputHash();
        }
        if (digest != null) {
          ModelReference ref =
              references.issue(lease, ARTIFACT_KIND, id, version.intValue(), digest);
          data.put(FIELD_ARTIFACT_REF, ref.ref());
        }
        if ("needs_correction".equals(data.get(FIELD_STATUS))) {
          DocumentArtifact current = artifacts.inspect(lease, id);
          if (current.requestHash() != null
              && !current.issues().isEmpty()
              && progress.observe(
                  lease,
                  ARTIFACT_KIND,
                  id,
                  current.requestHash(),
                  hash(JsonUtils.toCanonicalJson(current.issues())),
                  call.getToolUseBlock().getId())) {
            DocumentArtifact halted = artifacts.stopAfterNoProgress(lease, id, version.intValue());
            data.put(FIELD_STATUS, halted.state().getCode());
            List<Object> issues = new ArrayList<>(halted.issues());
            if (halted.issues().stream().noneMatch(issue -> "no_progress".equals(issue.code()))) {
              issues.add(Map.of("code", "no_progress", "path", "/source"));
            }
            data.put("issues", issues);
            data.put("repairAttemptsRemaining", 0);
            stopped = true;
          }
        }
        data.remove(FIELD_ARTIFACT_ID);
        data.remove("artifactVersion");
        data.remove("sourceHash");
        if ("mermaid".equals(data.get(FIELD_KIND))) {
          data.put("resolvedNodeType", "codeBlock");
          data.put("language", "mermaid");
          data.put(
              "previewable",
              "ready".equals(data.get(FIELD_STATUS))
                  && data.get("pages") instanceof List<?> pages
                  && !pages.isEmpty());
        }
      }
      TextBlock adapted = TextBlock.builder().text(JsonUtils.toJson(data)).build();
      blocks.add(adapted);
    }
    return ToolResultBlock.of(blocks, output.getMetadata())
        .withState(stopped ? ToolResultState.ERROR : output.getState())
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              java.security.MessageDigest.getInstance("SHA-256")
                  .digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    } catch (java.security.NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private ToolResultBlock error(ToolCallParam call, String code, String path) {
    return ToolResultBlock.text(
            JsonUtils.toJson(
                Map.of(
                    FIELD_STATUS,
                    "needs_correction",
                    "issues",
                    List.of(Map.of("code", code, "path", path)))))
        .withState(ToolResultState.ERROR)
        .withIdAndName(call.getToolUseBlock().getId(), call.getToolUseBlock().getName());
  }
}
