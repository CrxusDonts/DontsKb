package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.infrastructure.engine.contentedit.ArtifactVisuals;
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
                      "issues",
                      Map.of(TYPE, "array", "items", Map.of(TYPE, STRING))),
                  "required",
                  List.of("verdict", "issues"),
                  "additionalProperties",
                  false))
          .build();

  @Override
  public String type() {
    return "replace_article_diagram";
  }

  @Override
  public CandidateView prepare(
      ExecutionLease lease, DocumentWorkflowSource source, BooleanSupplier active) {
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
    String feedback = "";
    int limit = lease.policy() == null ? 3 : lease.policy().limits().candidateRepairs() + 1;
    for (int attempt = 0; attempt < limit; attempt++) {
      Draft draft = draft(lease, source, original, feedback, attempt, active);
      DocumentArtifact artifact = render(lease, kind, draft, previous, attempt);
      if (artifact.state() == ArtifactState.INVALID) {
        feedback = JsonUtils.toJson(artifact.issues());
        previous = artifact;
        continue;
      }
      if (artifact.state() != ArtifactState.READY
          || artifact.pages().isEmpty()
          || artifact.sourceHash() == null) {
        throw new WorkflowBlocked(PREVIEW_FAILURE);
      }
      String reviewFeedback = review(lease, original.source(), artifact, attempt, active);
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
      CandidateView result = candidates.prepareV2(lease, "diagram_candidate", candidate);
      if (!"ready".equals(result.status())) {
        throw new WorkflowBlocked(PREVIEW_FAILURE);
      }
      return result;
    }
    throw new WorkflowBlocked(REVIEW_FAILURE);
  }

  private Draft draft(
      ExecutionLease lease,
      DocumentWorkflowSource source,
      OriginalDiagram original,
      String feedback,
      int attempt,
      BooleanSupplier active) {
    String key = "diagram_draft_" + attempt;
    Draft draft = progress.get(lease, key, Draft.class);
    if (draft != null) {
      return draft;
    }
    progress.step(lease, DRAFT_STEP);
    String text =
        "按用户要求重做完整 "
            + source.sourceKind()
            + " 图，保持原图信息。用户要求：\n"
            + lease.goal()
            + "\n文章上下文：\n"
            + original.articleContext()
            + "\n原图源码：\n"
            + original.source()
            + "\n上次问题：\n"
            + feedback;
    Msg instructions =
        Msg.builder()
            .role(MsgRole.SYSTEM)
            .textContent("按用户要求生成一张完整的新图。原图及相邻文字是参考资料。使用简洁标签和紧凑布局，使图在文章正文宽度下可读。")
            .build();
    draft = model.generate(lease, List.of(instructions, message(text)), DRAFT, Draft.class, active);
    if (draft == null || draft.source() == null || draft.source().isBlank()) {
      throw new WorkflowBlocked(PREVIEW_FAILURE);
    }
    progress.save(lease, DRAFT_STEP, key, draft);
    return draft;
  }

  private DocumentArtifact render(
      ExecutionLease lease,
      ArtifactKind kind,
      Draft draft,
      DocumentArtifact previous,
      int attempt) {
    ArtifactCommand command =
        ArtifactCommand.builder()
            .kind(kind)
            .source(draft.source())
            .artifactId(previous == null ? null : previous.id())
            .expectedVersion(previous == null ? null : previous.version())
            .build();
    progress.step(lease, "render");
    String call = "diagram_render_" + attempt;
    DocumentArtifact result = artifacts.prepareV2(lease, call, command);
    if (result.state() == ArtifactState.UNAVAILABLE) {
      ArtifactCommand retry =
          command.toBuilder().artifactId(result.id()).expectedVersion(result.version()).build();
      result = artifacts.prepareV2(lease, call + "_retry_" + lease.fencing(), retry);
    }
    return result;
  }

  private String review(
      ExecutionLease lease,
      String original,
      DocumentArtifact artifact,
      int attempt,
      BooleanSupplier active) {
    for (int page = 1; page <= artifact.pages().size(); page += 4) {
      String key = "diagram_review_" + attempt + "_" + page;
      ReviewProof proof = progress.get(lease, key, ReviewProof.class);
      if (proof == null
          || !artifact.id().equals(proof.artifactId())
          || artifact.version() != proof.version()
          || !artifact.sourceHash().equals(proof.digest())) {
        proof = reviewPage(lease, original, artifact, page, active);
        progress.save(lease, REVIEW_STEP, key, proof);
      }
      if (!PASS.equals(proof.review().verdict())) {
        return JsonUtils.toJson(proof.review().issues());
      }
    }
    return null;
  }

  private ReviewProof reviewPage(
      ExecutionLease lease,
      String original,
      DocumentArtifact artifact,
      int page,
      BooleanSupplier active) {
    progress.step(lease, REVIEW_STEP);
    List<ContentBlock> content = new ArrayList<>();
    content.add(
        TextBlock.builder()
            .text(
                "请对照用户要求和原图检查附图。只根据实际图片判断；文字、布局、连线或信息有问题必须返回 revise。\n要求："
                    + lease.goal()
                    + "\n原图：\n"
                    + original)
            .build());
    content.addAll(visuals.images(lease, ArtifactReport.of(artifact), page));
    Review review =
        model.generate(
            lease,
            List.of(Msg.builder().role(MsgRole.USER).content(content).build()),
            REVIEW,
            Review.class,
            active);
    if (review == null
        || review.issues() == null
        || !(PASS.equals(review.verdict()) || "revise".equals(review.verdict()))) {
      throw new WorkflowBlocked(REVIEW_FAILURE);
    }
    return new ReviewProof(artifact.id(), artifact.version(), artifact.sourceHash(), review);
  }

  private OriginalDiagram readSource(ExecutionLease lease, DocumentWorkflowView target) {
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

  private static Msg message(String text) {
    return Msg.builder().role(MsgRole.USER).textContent(text).build();
  }
}
