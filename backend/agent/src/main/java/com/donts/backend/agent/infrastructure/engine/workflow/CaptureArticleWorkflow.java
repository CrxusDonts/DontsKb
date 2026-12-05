package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.tavily.dto.TavilyCallException;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.model.ToolSchema;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 根据受理时冻结的收集材料，经由 {@link DocumentAuthoringService} 编译生成文章新建提案。 */
@Component
@RequiredArgsConstructor
public class CaptureArticleWorkflow implements DocumentWorkflow {
  /** 无法读取卡片或网页正文时的阻断原因。 */
  private static final String SOURCE_UNAVAILABLE = "capture_source_unavailable";

  /** 草稿的交换格式字段名。 */
  private static final String MARKDOWN = "markdown";

  /** 租约范围内已冻结的材料存储。 */
  private final TaskMaterialStore materialStore;

  /** 外部读取预算预留端口。 */
  private final TaskBudgetStore budgets;

  /** 工具执行轨迹存储端口。 */
  private final ExecutionHistoryStore history;

  /** 材料完整性读取。 */
  private final KnowledgeMaterials materials;

  /** 受控网页提取。 */
  private final TavilyTools tavily;

  /** 结构化草稿生成。 */
  private final WorkflowModel model;

  /** 无状态文档直写与编译服务。 */
  private final DocumentAuthoringService authoring;

  /** 草稿检查点。 */
  private final DocumentWorkflowProgress progress;

  @Override
  public String type() {
    return DocumentWorkflowInput.ORGANIZE_CAPTURE;
  }

  @Override
  public WorkflowDraft prepare(
      RunInput input, DocumentWorkflowSource source, BooleanSupplier active) {
    RunLease lease = input.lease();
    progress.step(lease, "read_source");
    // 1. 读取受理时冻结的收集卡片内容，并在需要时提取受控公开网页正文。
    MaterialContent frozen =
        materialStore.material(lease, "capture:" + source.target().captureId()).orElseThrow();
    String original = materials.content(lease.ownerId(), frozen);
    String external = extract(lease, source, active, original);
    Map<?, ?> web = external == null ? null : JsonUtils.fromJson(external, Map.class);
    String provenance = provenance(source, web);
    Map<String, Object> request = new LinkedHashMap<>();
    request.put("goal", input.goal());
    request.put("cardTitle", frozen.metadata().title());
    request.put("cardText", original);
    if (web != null) {
      request.put("web", web);
    }
    progress.step(lease, "draft");
    // 2. 在修复预算上限内生成结构化草稿、附加来源段并编译为强类型新建提案。
    String lastError = null;
    ExecutionLimits limits = input.policy() == null ? null : input.policy().limits();
    int limit = limits == null ? 3 : limits.candidateRepairs() + 1;
    for (int attempt = 0; attempt < limit; attempt++) {
      String key = "capture_draft_" + attempt;
      Draft draft = progress.get(lease, key, Draft.class);
      if (draft == null) {
        if (lastError != null) {
          request.put("issues", List.of(Map.of("message", lastError)));
        }
        Msg instruction =
            Msg.builder()
                .role(MsgRole.SYSTEM)
                .textContent(AgentPrompt.CAPTURE_ARTICLE_DRAFT.text())
                .build();
        Msg userPrompt =
            Msg.builder().role(MsgRole.USER).textContent(JsonUtils.toJson(request)).build();
        draft =
            model.generate(lease, List.of(instruction, userPrompt), schema(), Draft.class, active);
        if (draft == null
            || draft.title() == null
            || draft.title().isBlank()
            || draft.markdown() == null
            || draft.markdown().isBlank()) {
          throw new WorkflowBlocked("model_output_incomplete");
        }
        progress.save(lease, "draft", key, draft);
      }
      try {
        CreateProposalContent create =
            authoring.compileCreateProposal(
                lease, draft.title(), draft.markdown() + "\n\n" + provenance, null);
        String proposalId =
            UUID.nameUUIDFromBytes(
                    (lease.taskId() + ":" + lease.goalRevision() + ":capture-article")
                        .getBytes(StandardCharsets.UTF_8))
                .toString();
        return WorkflowDraft.forCreate(proposalId, create);
      } catch (RuntimeException failed) {
        lastError = failed.getMessage() == null ? "编译校验失败" : failed.getMessage();
      }
    }
    throw new WorkflowBlocked("document_candidate_pending");
  }

  private String extract(
      RunLease lease, DocumentWorkflowSource source, BooleanSupplier active, String original) {
    boolean provided = DocumentWorkflowInput.PROVIDED_TEXT.equals(source.sourceMode());
    if (!"link".equals(source.sourceKind()) || provided) {
      if (original == null || original.isBlank()) {
        throw new WorkflowBlocked(SOURCE_UNAVAILABLE);
      }
      return null;
    }
    try {
      String url = source.sourceUrl();
      if (url == null || url.isBlank()) {
        throw new WorkflowBlocked(SOURCE_UNAVAILABLE);
      }
      return tavily
          .captureExtract(lease, url, active, budgets, history)
          .orElseThrow(() -> new WorkflowBlocked("tavily_not_configured"));
    } catch (TavilyCallException | IllegalArgumentException failure) {
      throw new WorkflowBlocked(SOURCE_UNAVAILABLE);
    }
  }

  private static ToolSchema schema() {
    return ToolSchema.builder()
        .name("draft_capture_article")
        .description("根据实际材料生成文章草稿")
        .parameters(
            ToolSchemas.object(
                Map.of("title", ToolSchemas.string(), MARKDOWN, ToolSchemas.string()),
                List.of("title", MARKDOWN)))
        .build();
  }

  private static String provenance(DocumentWorkflowSource source, Map<?, ?> extracted) {
    String kind =
        switch (source.sourceKind()) {
          case "link" -> "链接卡片";
          case "quote" -> "摘录卡片";
          default -> "笔记卡片";
        };
    String scope =
        DocumentWorkflowInput.PROVIDED_TEXT.equals(source.sourceMode())
            ? "正文由用户提供；未读取网页。"
            : extracted != null ? "正文来自链接网页。" : "依据卡片中保存的文字和备注。";
    String url = source.sourceUrl();
    String limitations = "";
    if (extracted != null
        && extracted.get("limitations") instanceof List<?> values
        && !values.isEmpty()) {
      limitations = "\n\n读取限制：" + String.join("；", values.stream().map(String::valueOf).toList());
    }
    return "## 来源\n\n"
        + kind
        + "；"
        + scope
        + (url == null || url.isBlank()
            ? ""
            : "\n\n原始来源：" + url.replace("\n", " ").replace("\r", " "))
        + limitations;
  }

  /**
   * 模型生成的文章草稿。
   *
   * @param title 文章标题
   * @param markdown 文章正文
   */
  record Draft(String title, String markdown) {}
}
