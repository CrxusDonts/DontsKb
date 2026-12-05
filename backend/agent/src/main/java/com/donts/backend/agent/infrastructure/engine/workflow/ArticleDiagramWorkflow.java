package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.artifact.BlockSources;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactIssueCode;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.RenderOutcome;
import com.donts.backend.agent.application.content.artifact.dto.RenderedPage;
import com.donts.backend.agent.application.content.artifact.dto.ValidatedSource;
import com.donts.backend.agent.application.content.artifact.port.ArtifactRenderer;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ToolSchema;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/** 以真实离线渲染、{@link ImageDownscaler} 视觉检查与 {@link DocumentAuthoringService} 准备单个文章图块的替换提案。 */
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

  /** 图源语法校验器。 */
  private final ArtifactSources sources;

  /** E2B 固定离线渲染器。 */
  private final ArtifactRenderer renderer;

  /** 私有附件幂等上传入口（DrawIO 永久资产上传）。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 无状态文档编辑提案编译器。 */
  private final DocumentAuthoringService authoring;

  /**
   * 完整图源。
   *
   * @param source 图表源码文本
   */
  record Draft(String source) {}

  /**
   * 模型的视觉判定。
   *
   * @param verdict 判定结论（pass / revise）
   * @param issues 发现的视觉或结构问题列表
   */
  record Review(String verdict, List<String> issues) {}

  /**
   * 将视觉判定绑定到确切图源摘要。
   *
   * @param digest 图源内容的 SHA-256 摘要
   * @param review 对应的视觉判定结果
   */
  record ReviewProof(String digest, Review review) {}

  /**
   * 模型读取原图时所需的局部文章上下文。
   *
   * @param source 原图源码文本
   * @param articleContext 原图所在文章的局部上下文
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
  public WorkflowDraft prepare(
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
    List<?> feedback = List.of();
    int limit = input.policy() == null ? 3 : input.policy().limits().candidateRepairs() + 1;
    for (int attempt = 0; attempt < limit; attempt++) {
      Draft draft = draft(input, source, original, feedback, attempt, active);
      ValidatedSource validated;
      RenderOutcome rendered;
      try {
        validated = sources.validate(kind, draft.source(), false);
        progress.step(lease, "render");
        rendered = renderWithRetry(lease, kind, validated);
      } catch (ArtifactSourceException invalid) {
        ArtifactIssueCode code =
            ArtifactIssueCode.findByCode(invalid.getIssue().code()).orElse(null);
        if (code != null && code.isEnvironment()) {
          throw new WorkflowBlocked(PREVIEW_FAILURE);
        }
        feedback = List.of(invalid.getIssue());
        continue;
      }
      if (rendered.pages().isEmpty()) {
        throw new WorkflowBlocked(PREVIEW_FAILURE);
      }
      String digest = ContentDigests.sha256(validated.source());
      List<String> reviewFeedback =
          review(input, original.source(), digest, rendered.pages(), attempt, active);
      if (reviewFeedback != null) {
        feedback = reviewFeedback;
        continue;
      }
      String replacementMarkdown =
          buildReplacementMarkdown(lease, kind, validated, rendered.pages());
      progress.step(lease, "prepare_review");
      try {
        EditProposalContent edit =
            authoring.compileEditProposal(
                lease,
                target.documentId(),
                target.baseRevision(),
                List.of(
                    new DocumentEditOp.ReplaceBlock(target.blockId(), replacementMarkdown, null)),
                null,
                null);
        String proposalId =
            UUID.nameUUIDFromBytes(
                    (lease.taskId()
                            + ":"
                            + lease.goalRevision()
                            + ":replace-diagram:"
                            + target.blockId())
                        .getBytes(StandardCharsets.UTF_8))
                .toString();
        return WorkflowDraft.forEdit(proposalId, target.documentId(), edit);
      } catch (RuntimeException failed) {
        throw new WorkflowBlocked(PREVIEW_FAILURE);
      }
    }
    throw new WorkflowBlocked(REVIEW_FAILURE);
  }

  private RenderOutcome renderWithRetry(
      RunLease lease, ArtifactKind kind, ValidatedSource validated) {
    try {
      return renderer.renderOutcome(lease, kind, validated, null);
    } catch (ArtifactSourceException failed) {
      ArtifactIssueCode code = ArtifactIssueCode.findByCode(failed.getIssue().code()).orElse(null);
      if (code != null && code.isEnvironment()) {
        return renderer.renderOutcome(lease, kind, validated, null);
      }
      throw failed;
    }
  }

  private String buildReplacementMarkdown(
      RunLease lease, ArtifactKind kind, ValidatedSource validated, List<RenderedPage> pages) {
    if (kind == ArtifactKind.MERMAID) {
      return "```mermaid\n" + validated.source() + "\n```";
    }
    AssetUploadApi uploader = uploads == null ? null : uploads.getIfAvailable();
    if (uploader == null) {
      throw new WorkflowBlocked(PREVIEW_FAILURE);
    }
    String seed =
        lease.taskId()
            + ":"
            + lease.goalRevision()
            + ":"
            + ContentDigests.sha256(validated.source());
    AssetApi.AssetView sourceAsset =
        uploader.uploadOnce(
            lease.ownerId(),
            UUID.nameUUIDFromBytes((seed + ":src").getBytes(StandardCharsets.UTF_8)).toString(),
            "diagram.drawio",
            MediaType.TEXT_PLAIN_VALUE,
            validated.source().getBytes(StandardCharsets.UTF_8));
    AssetApi.AssetView previewAsset =
        uploader.uploadOnce(
            lease.ownerId(),
            UUID.nameUUIDFromBytes((seed + ":prev").getBytes(StandardCharsets.UTF_8)).toString(),
            "diagram-preview.png",
            MediaType.IMAGE_PNG_VALUE,
            pages.getFirst().png());
    return "![图表](dontskb-diagram:" + sourceAsset.id() + ":" + previewAsset.id() + ")";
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
    if (draft == null || StringUtils.isBlank(draft.source())) {
      throw new WorkflowBlocked(PREVIEW_FAILURE);
    }
    progress.save(lease, DRAFT_STEP, key, draft);
    return draft;
  }

  private List<String> review(
      RunInput input,
      String original,
      String digest,
      List<RenderedPage> pages,
      int attempt,
      BooleanSupplier active) {
    RunLease lease = input.lease();
    for (int page = 1; page <= pages.size(); page += 4) {
      String key = "diagram_review_" + attempt + "_" + page;
      ReviewProof proof = progress.get(lease, key, ReviewProof.class);
      if (proof == null || !digest.equals(proof.digest())) {
        proof = reviewPage(input, original, digest, pages, page, active);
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
      String digest,
      List<RenderedPage> pages,
      int firstPage,
      BooleanSupplier active) {
    RunLease lease = input.lease();
    progress.step(lease, REVIEW_STEP);
    int end = Math.min(pages.size(), firstPage - 1 + 4);
    List<ContentBlock> images = new ArrayList<>();
    for (int i = firstPage - 1; i < end; i++) {
      ImageDownscaler.ScaledImage scaled =
          ImageDownscaler.downscale(pages.get(i).png(), MediaType.IMAGE_PNG_VALUE);
      Base64Source base64 =
          new Base64Source(scaled.mediaType(), Base64.getEncoder().encodeToString(scaled.bytes()));
      images.add(new ImageBlock(base64));
    }
    Map<String, Object> request =
        Map.of("goal", input.goal(), "originalSource", original, "firstPage", firstPage);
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
    return new ReviewProof(digest, review);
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
