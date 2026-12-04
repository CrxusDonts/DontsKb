package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.ToolSchema;
import java.util.*;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 以真实渲染和视觉检查准备单个文章图块的替换。 */
@Component
@RequiredArgsConstructor
class ArticleDiagramWorkflow implements DocumentWorkflow {
  /** JSON 类型字段。 */
  private static final String TYPE = "type";

  /** 图源字段。 */
  private static final String SOURCE = "source";

  /** 渲染或视觉复核指出的具体问题。 */
  private static final String ISSUES = "issues";

  /** JSON 字符串类型。 */
  private static final String STRING = "string";

  /** 视觉检查通过的判定。 */
  private static final String PASS = "pass";

  /** 生成图源步骤。 */
  private static final String DRAFT_STEP = "draft";

  /** 视觉检查步骤。 */
  private static final String REVIEW_STEP = "visual_review";

  /** 图形准备失败的原因。 */
  private static final String PREVIEW_FAILURE = "diagram_preview_unavailable";

  /** 视觉检查失败的原因。 */
  private static final String REVIEW_FAILURE = "diagram_visual_review_failed";

  /** 租约内持久化步骤和检查点。 */
  private final DocumentWorkflowProgress progress;

  /** 调用当前选择的模型。 */
  private final WorkflowModel model;

  /** 按文章修订读取原图。 */
  private final BlockSources blocks;

  /** 校验和渲染完整作品。 */
  private final DocumentArtifacts artifacts;

  /** 读取归属校验后的真实图片。 */
  private final ArtifactVisuals visuals;

  /** 准备原文修订候选。 */
  private final DocumentCandidates candidates;

  /** 完整图源。
   * @param source 图源
   */
  record Draft(String source) {}

  /** 模型的视觉判定。
   * @param verdict 判定
   * @param issues 问题
   */
  record Review(String verdict, List<String> issues) {}

  /** 将视觉判定绑定到确切作品版本。
   * @param artifactId 作品身份
   * @param version 作品版本
   * @param digest 图源摘要
   * @param review 视觉判定
   */
  record ReviewProof(String artifactId, int version, String digest, Review review) {}

  /**
   * 模型读取原图时所需的局部文章上下文。
   *
   * @param source 完整的原图源码
   * @param articleContext 文章标题与相邻文字
   */
  private record OriginalDiagram(String source, String articleContext) {}

  /** 图源生成协议。 */
  private static final ToolSchema DRAFT =
      ToolSchema.builder()
          .name("draft_replacement_diagram")
          .description("输出完整替换图源，不输出局部补丁")
          .parameters(
              Map.of(
                  TYPE,
                  "object",
                  "properties",
                  Map.of(SOURCE, Map.of(TYPE, STRING)),
                  "required",
                  List.of(SOURCE),
                  "additionalProperties",
                  false))
          .build();

  /** 视觉检查协议。 */
  private static final ToolSchema REVIEW =
      ToolSchema.builder()
          .name("review_diagram")
          .description("检查真实渲染图，返回 pass 或 revise 和问题列表")
          .parameters(
              Map.of(
                  TYPE,
                  "object",
                  "properties",
                  Map.of(
                      "verdict",
                      Map.of(TYPE, STRING, "enum", List.of(PASS, "revise")),
                      ISSUES,
                      Map.of(TYPE, "array", "items", Map.of(TYPE, STRING))),
                  "required",
                  List.of("verdict", ISSUES),
                  "additionalProperties",
                  false))
          .build();

  @Override
  public String type() {
    return "replace_article_diagram";
  }

  @Override
  public CandidateView prepare(
      RunInput input, DocumentWorkflowSource source, BooleanSupplier active) {
    RunLease lease = input.lease();
    DocumentWorkflowView target = source.target();
    ArtifactKind kind =
        switch (source.sourceKind()) {
          case "mermaid" -> ArtifactKind.MERMAID;
          case "drawio" -> ArtifactKind.DRAWIO;
          default -> throw new WorkflowBlocked(PREVIEW_FAILURE);
        };
    progress.step(lease, "read_source");
    OriginalDiagram original = readSource(lease, target);
    DocumentArtifact previous = null;
    List<?> feedback = List.of();
    int limit = input.policy() == null ? 3 : input.policy().limits().candidateRepairs() + 1;
    for (int attempt = 0; attempt < limit; attempt++) {
      Draft draft = draft(input, source, original, feedback, attempt, active);
      DocumentArtifact artifact = render(input, kind, draft, previous, attempt);
      if (artifact.state() == ArtifactState.INVALID) {
        feedback = artifact.issues();
        previous = artifact;
        continue;
      }
      if (artifact.state() != ArtifactState.READY
          || artifact.pages().isEmpty()
          || artifact.sourceHash() == null) {
        throw new WorkflowBlocked(PREVIEW_FAILURE);
      }
      List<String> reviewFeedback = review(input, original.source(), artifact, attempt, active);
      if (reviewFeedback != null) {
        feedback = reviewFeedback;
        previous = artifact;
        continue;
      }
      CandidateCommand candidate =
          CandidateCommand.builder()
              .mode(CandidateMode.EDIT)
              .documentId(target.documentId())
              .baseRevision(target.baseRevision())
              .format("native")
              .operations(
                  List.of(
                      Map.of(
                          TYPE,
                          "replace_artifact",
                          "blockId",
                          target.blockId(),
                          "artifactId",
                          artifact.id())))
              .build();
      progress.step(lease, "prepare_review");
      CandidateView result =
          candidates.prepare(
              lease,
              "diagram_candidate",
              candidate,
              input.policy() == null ? null : input.policy().limits());
      if (!"ready".equals(result.status())) {
        throw new WorkflowBlocked(PREVIEW_FAILURE);
      }
      return result;
    }
    throw new WorkflowBlocked(REVIEW_FAILURE);
  }

  private Draft draft(
      RunInput input,
      DocumentWorkflowSource source,
      OriginalDiagram original,
      List<?> feedback,
      int attempt,
      BooleanSupplier active) {
    RunLease lease = input.lease();
    String key = "diagram_draft_" + attempt;
    Draft draft = progress.get(lease, key, Draft.class);
    if (draft != null) {
      return draft;
    }
    progress.step(lease, DRAFT_STEP);
    Map<String, Object> request = new LinkedHashMap<>();
    request.put("goal", input.goal());
    request.put("diagramKind", source.sourceKind());
    request.put("original", original);
    if (!feedback.isEmpty()) {
      request.put(ISSUES, feedback);
    }
    Msg instructions =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.ARTICLE_DIAGRAM_DRAFT.text())
            .build();
    Msg user = Msg.builder().role(MsgRole.USER).textContent(JsonUtils.toJson(request)).build();
    draft = model.generate(lease, List.of(instructions, user), DRAFT, Draft.class, active);
    if (draft == null || draft.source() == null || draft.source().isBlank()) {
      throw new WorkflowBlocked(PREVIEW_FAILURE);
    }
    progress.save(lease, DRAFT_STEP, key, draft);
    return draft;
  }

  private DocumentArtifact render(
      RunInput input, ArtifactKind kind, Draft draft, DocumentArtifact previous, int attempt) {
    RunLease lease = input.lease();
    ArtifactCommand command =
        ArtifactCommand.builder()
            .kind(kind)
            .source(draft.source())
            .artifactId(previous == null ? null : previous.id())
            .expectedVersion(previous == null ? null : previous.version())
            .build();
    progress.step(lease, "render");
    String call = "diagram_render_" + attempt;
    ExecutionLimits limits = input.policy() == null ? null : input.policy().limits();
    DocumentArtifact result = artifacts.prepare(lease, call, command, limits);
    if (result.state() == ArtifactState.UNAVAILABLE) {
      ArtifactCommand retry =
          command.toBuilder().artifactId(result.id()).expectedVersion(result.version()).build();
      result = artifacts.prepare(lease, call + "_retry_" + lease.fencing(), retry, limits);
    }
    return result;
  }

  private List<String> review(
      RunInput input,
      String original,
      DocumentArtifact artifact,
      int attempt,
      BooleanSupplier active) {
    RunLease lease = input.lease();
    for (int page = 1; page <= artifact.pages().size(); page += 4) {
      String key = "diagram_review_" + attempt + "_" + page;
      ReviewProof proof = progress.get(lease, key, ReviewProof.class);
      if (proof == null
          || !artifact.id().equals(proof.artifactId())
          || artifact.version() != proof.version()
          || !artifact.sourceHash().equals(proof.digest())) {
        proof = reviewPage(input, original, artifact, page, active);
        progress.save(lease, REVIEW_STEP, key, proof);
      }
      if (!PASS.equals(proof.review().verdict())) {
        return proof.review().issues();
      }
    }
    return null;
  }

  private ReviewProof reviewPage(
      RunInput input,
      String original,
      DocumentArtifact artifact,
      int page,
      BooleanSupplier active) {
    RunLease lease = input.lease();
    progress.step(lease, REVIEW_STEP);
    List<ContentBlock> images =
        visuals.images(lease, ArtifactReport.of(artifact), page).stream()
            .filter(ImageBlock.class::isInstance)
            .toList();
    if (images.size() != Math.min(4, artifact.pages().size() - page + 1)) {
      throw new WorkflowBlocked(REVIEW_FAILURE);
    }
    Map<String, Object> request =
        Map.of("goal", input.goal(), "originalSource", original, "firstPage", page);
    List<ContentBlock> content = new ArrayList<>();
    TextBlock evidence = TextBlock.builder().text(JsonUtils.toJson(request)).build();
    content.add(evidence);
    content.addAll(images);
    Msg instructions =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent(AgentPrompt.ARTICLE_DIAGRAM_REVIEW.text())
            .build();
    Msg userMessage = Msg.builder().role(MsgRole.USER).content(content).build();
    Review review =
        model.generate(lease, List.of(instructions, userMessage), REVIEW, Review.class, active);
    if (review == null
        || review.issues() == null
        || !(PASS.equals(review.verdict()) || "revise".equals(review.verdict()))) {
      throw new WorkflowBlocked(REVIEW_FAILURE);
    }
    return new ReviewProof(artifact.id(), artifact.version(), artifact.sourceHash(), review);
  }

  private OriginalDiagram readSource(RunLease lease, DocumentWorkflowView target) {
    StringBuilder result = new StringBuilder();
    String cursor = null;
    String context = "";
    do {
      Map<String, Object> page =
          blocks.readForWorkflow(
              lease, target.documentId(), target.blockId(), target.baseRevision(), cursor);
      if (cursor == null) {
        context =
            page.getOrDefault("articleTitle", "")
                + "\n"
                + Objects.toString(page.get("nearbyText"), "");
      }
      result.append((String) page.get(SOURCE));
      cursor = (String) page.get("cursor");
    } while (cursor != null);
    return new OriginalDiagram(result.toString(), context);
  }
}
