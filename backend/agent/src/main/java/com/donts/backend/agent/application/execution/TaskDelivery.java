package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchJob;
import com.donts.backend.agent.application.tavily.dto.TavilyResearchState;
import com.donts.backend.agent.application.tavily.port.TavilyResearchStore;
import com.donts.backend.agent.domain.task.model.ActionRequirement;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.AnswerEvidence;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.CaptureRequirement;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.CreatedDocumentEvidence;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryEvidence;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.DraftOutputEvidence;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.ExecutedActionEvidence;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.PendingActionEvidence;
import com.donts.backend.agent.domain.task.model.PreparedCaptureEvidence;
import com.donts.backend.agent.domain.task.model.PreparedDocumentEvidence;
import com.donts.backend.agent.domain.task.model.PreparedEditEvidence;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.PublishedOutputEvidence;
import com.donts.backend.agent.domain.task.model.SavedCaptureEvidence;
import com.donts.backend.agent.domain.task.model.SavedEditEvidence;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.UnknownActionEvidence;
import com.donts.backend.agent.domain.task.service.RequestedOutputs;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 基于持久化权威事实的逐项交付评估服务；统一接管旧版 CandidateSettlement 收口判断。
 * 核心产品原则：已正式发布的工作区产物或已落地的业务回执保持 DELIVERED，后续步骤失败时进入 PARTIAL_DELIVERED 而非丢弃已完成成果。
 */
@Service
@RequiredArgsConstructor
public class TaskDelivery {

  /** 冻结材料标识由服务端生成；任意链接文本不能回注到系统消息中。 */
  private static final Pattern MATERIAL_UUID =
      Pattern.compile("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");

  /** 任务与交付要求存储端口。 */
  private final TaskStore tasks;

  /** 审批提案与正式回执查询端口。 */
  private final ApprovalStore approvals;

  /** 工作区产物存储端口。 */
  private final WorkspaceOutputStore workspaceOutputs;

  /** 联网研究任务状态存储端口。 */
  private final TavilyResearchStore tavilyResearch;

  /** 冻结材料及跨任务阅读溯源端口。 */
  private final TaskMaterialStore materials;

  /** 租约围栏端口（读取受目标修订约束的研究事实）。 */
  private final TaskFence fence;

  /**
   * 确保当前目标修订至少存在一组明确的交付要求；缺失时按工作流类型或默认答复要求持久化初始化。
   *
   * @param input 不可变运行输入
   * @return 当前生效的交付要求列表
   */
  public List<DeliveryRequirement> ensureRequirements(RunInput input) {
    List<DeliveryRequirement> requirements = requirementsFor(input);
    if (!requirements.equals(input.deliveryRequirements())) {
      RunLease lease = input.lease();
      tasks.saveInitialDeliveries(
          lease.ownerId(), lease.taskId(), lease.goalRevision(), requirements);
    }
    return requirements;
  }

  private static List<DeliveryRequirement> requirementsFor(RunInput input) {
    RunLease lease = input.lease();
    List<DeliveryRequirement> initial = input.deliveryRequirements();
    if (initial.isEmpty()) {
      initial = defaultRequirements(input);
    }
    return RequestedOutputs.declare(lease.taskId(), lease.goalRevision(), input.goal(), initial);
  }

  private static List<DeliveryRequirement> defaultRequirements(RunInput input) {
    RunLease lease = input.lease();
    List<DeliveryRequirement> derived = new ArrayList<>();
    // 1. 显式文档工作流按目标类型生成对应的正式新建或定点编辑交付要求。
    if (input.workflow() != null && input.workflow().target() != null) {
      DocumentWorkflowView target = input.workflow().target();
      if (DocumentWorkflowInput.ORGANIZE_CAPTURE.equals(target.type())) {
        derived.add(
            new CreateDocumentRequirement(
                deterministicId(lease, "workflow:create"),
                lease.goalRevision(),
                "整理并新建知识文档",
                true));
      } else if (DocumentWorkflowInput.REPLACE_DIAGRAM.equals(target.type())
          && target.documentId() != null) {
        EditRequirement editReq =
            EditRequirement.builder()
                .deliveryId(deterministicId(lease, "workflow:edit:" + target.documentId()))
                .goalRevision(lease.goalRevision())
                .label("替换文章中的图表块")
                .documentId(target.documentId())
                .baseRevision(Math.max(0L, target.baseRevision()))
                .required(true)
                .build();
        derived.add(editReq);
      }
    }
    // 2. 普通通用任务默认至少包含面向用户的直接回答要求。
    if (derived.isEmpty()) {
      derived.add(
          new AnswerRequirement(
              deterministicId(lease, "answer"), lease.goalRevision(), "回复用户请求", true));
    }
    return List.copyOf(derived);
  }

  /**
   * 运行中阶段性交付核验：供 AgentEngine 在模型返回候选答复前检查是否存在未提交候选、未完研究或缺失必选项。
   *
   * @param input 当前运行输入
   * @param candidateAnswer 已完整返回的候选答复；查询异常后的停机事实时为空
   * @return 运行中交付评估结论（存在可补做缺口时返回 NEEDS_WORK 及精准指令）
   */
  public DeliveryProgress assessProgress(RunInput input, String candidateAnswer) {
    RunLease lease = input.lease();
    AuthoritativeFacts facts = loadFacts(lease);
    RequirementBundle bundle =
        collectRequirementsAndEvidence(input, facts, candidateAnswer, List.of());
    List<DeliveryItem> items = evaluateAll(bundle.requirements(), bundle.evidence());

    // 1. 已派发且结果未知的操作与待确认提案先行收口，禁止向模型继续发起补做。
    DeliveryAssessment committed = committedStop(facts, items, bundle.requirements());
    if (committed != null) {
      return new DeliveryProgress(
          committed.verdict(), null, committed.blockerCode(), !bundle.missingCitations().isEmpty());
    }
    String work = outstandingWork(facts, items);
    if (!bundle.missingCitations().isEmpty()) {
      String repair = citationRepair(bundle.missingCitations());
      return new DeliveryProgress(
          DeliveryVerdict.NEEDS_WORK, work == null ? repair : work + "\n" + repair, null, true);
    }
    return new DeliveryProgress(
        work == null ? DeliveryVerdict.COMPLETE : DeliveryVerdict.NEEDS_WORK, work, null, false);
  }

  private static String citationRepair(Set<String> missing) {
    List<String> ids =
        missing.stream().filter(id -> MATERIAL_UUID.matcher(id).matches()).limit(20).toList();
    String listed = ids.isEmpty() ? "" : "：" + String.join("、", ids);
    return "上一答复中有 "
        + missing.size()
        + " 个材料引用缺少本轮阅读证据"
        + listed
        + "。从工作集或 search_references（refType=material）取得匹配的 handle，用 open_reference 读取正文。"
        + "若已知来源文章或收集卡片，可用 read_document(documentId) 或 read_capture(captureId) 读取。"
        + "按返回的材料 ID 引用能支持结论的正文。无法核实时，删除对应引用并收窄结论或说明缺口。";
  }

  private static String outstandingWork(AuthoritativeFacts facts, List<DeliveryItem> items) {
    // 2. 联网研究仍在进行中时提示模型先查询结果，避免过早宣告完成。
    if (facts.researchJob().isPresent()
        && isResearchInProgress(facts.researchJob().get().state())) {
      return "联网研究任务仍在进行中，请先调用 tavily_research_result 获取完整结果后再总结回答。";
    }
    if (facts.nextEdit().isPresent()) {
      OperationReceipt receipt = facts.nextEdit().get().receipt();
      return "文章 "
          + receipt.targetId()
          + " 已保存到修订 "
          + receipt.revision()
          + "。继续下一段："
          + receipt.segment().next()
          + "。";
    }
    // 4. 检查除最终回答外的其他必选交付项是否仍欠缺。
    List<String> missingLabels = new ArrayList<>();
    for (DeliveryItem item : items) {
      if (item.required()
          && item.kindEnum() != DeliveryKind.ANSWER
          && !item.isDelivered()
          && !item.isPendingApproval()) {
        missingLabels.add(
            item.kindEnum() == DeliveryKind.OUTPUT
                ? item.label() + "（调用 " + AgentToolNames.PUBLISH_OUTPUT + " 发布）"
                : item.label());
      }
    }
    if (!missingLabels.isEmpty()) {
      return "以下必选交付项尚未完成，请补齐后再结束回答：" + String.join("、", missingLabels) + "。";
    }
    return null;
  }

  /**
   * 执行结束后的权威最终交付评估；所有已完成交付项（如已发布工作区产物、已落库回执）独立保留 DELIVERED 状态。
   *
   * @param input 不可变运行输入
   * @param engineResult 引擎或工作流返回的封闭结果
   * @return 权威交付评估结论
   */
  public DeliveryAssessment assess(RunInput input, EngineRunResult engineResult) {
    RunLease lease = input.lease();
    AuthoritativeFacts facts = loadFacts(lease);

    // 1. 提取引擎产出的候选答复或部分答复与附加证据。
    String candidateAnswer = extractAnswer(engineResult);
    List<DeliveryEvidence> extraEvidence =
        engineResult instanceof EngineRunResult.Completed completed
            ? completed.evidence()
            : List.of();
    RequirementBundle bundle =
        collectRequirementsAndEvidence(input, facts, candidateAnswer, extraEvidence);
    List<DeliveryRequirement> requirements = bundle.requirements();
    List<DeliveryItem> items = evaluateAll(requirements, bundle.evidence());

    // 仅将实质性交付（工作区正式产物、已落地文档/摘录/外部动作回执）计为“部分已交付”，
    // 防止模型在后续阻塞或遗留未决作品时仅凭说明性文字误判为 PARTIAL_DELIVERED。
    boolean hasDelivered = hasSubstantiveDelivery(items);
    String verifiedAnswer = bundle.missingCitations().isEmpty() ? candidateAnswer : null;

    // 2. 分支一：明确等待用户审批或澄清回复。
    if (engineResult instanceof EngineRunResult.PausedForDecision) {
      return new DeliveryAssessment(
          DeliveryVerdict.AWAITING_DECISION, items, requirements, null, null, null);
    }
    // 3. 分支二：外部操作结果未知，保留所有已完成交付项并阻止自动重放。
    if (engineResult instanceof EngineRunResult.OutcomeUnknown) {
      return unknownAssessment(items, requirements, hasDelivered);
    }
    // 4. 分支三：后续执行失败；若有已交付产物或回执则进入 PARTIAL_DELIVERED，绝不抹除已完成成果。
    if (engineResult instanceof EngineRunResult.Failed failed) {
      DeliveryAssessment committed =
          TaskBlockerCode.isModelFailure(failed.blockerCode())
              ? committedStop(facts, items, requirements)
              : null;
      return committed != null
          ? committed
          : failedAssessment(failed, items, requirements, verifiedAnswer, hasDelivered);
    }
    // 5. 分支四：执行循环正常结束，按全部权威交付项与挂起约束做最终裁决。
    return completedAssessment(
        facts,
        items,
        requirements,
        verifiedAnswer,
        hasDelivered,
        !bundle.missingCitations().isEmpty());
  }

  private static DeliveryAssessment committedStop(
      AuthoritativeFacts facts, List<DeliveryItem> items, List<DeliveryRequirement> requirements) {
    boolean researchUnknown =
        facts.researchJob().filter(job -> job.state() == TavilyResearchState.UNKNOWN).isPresent();
    boolean unresolvedWrite =
        facts.proposals().stream()
            .anyMatch(
                p ->
                    ProposalStatus.UNKNOWN.getCode().equals(p.status())
                        || ProposalStatus.EXECUTING.getCode().equals(p.status()));
    if (researchUnknown
        || unresolvedWrite
        || items.stream().anyMatch(item -> item.statusEnum() == DeliveryStatus.UNKNOWN)) {
      return unknownAssessment(items, requirements, hasSubstantiveDelivery(items));
    }
    boolean pending =
        facts.proposals().stream()
            .anyMatch(proposal -> ProposalStatus.PENDING.getCode().equals(proposal.status()));
    if (pending || items.stream().anyMatch(DeliveryItem::isPendingApproval)) {
      return new DeliveryAssessment(
          DeliveryVerdict.AWAITING_DECISION, items, requirements, null, null, null);
    }
    return null;
  }

  private static boolean hasSubstantiveDelivery(List<DeliveryItem> items) {
    return items.stream()
        .anyMatch(item -> item.isDelivered() && item.kindEnum() != DeliveryKind.ANSWER);
  }

  private static DeliveryAssessment unknownAssessment(
      List<DeliveryItem> items, List<DeliveryRequirement> requirements, boolean hasDelivered) {
    DeliveryVerdict verdict =
        hasDelivered ? DeliveryVerdict.PARTIAL_DELIVERED : DeliveryVerdict.BLOCKED;
    return new DeliveryAssessment(
        verdict,
        items,
        requirements,
        null,
        null,
        TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode());
  }

  private static DeliveryAssessment failedAssessment(
      EngineRunResult.Failed failed,
      List<DeliveryItem> items,
      List<DeliveryRequirement> requirements,
      String candidateAnswer,
      boolean hasDelivered) {
    DeliveryVerdict verdict =
        hasDelivered ? DeliveryVerdict.PARTIAL_DELIVERED : DeliveryVerdict.BLOCKED;
    String safePartial =
        hasDelivered && candidateAnswer != null && !candidateAnswer.isBlank()
            ? candidateAnswer
            : null;
    String blocker =
        failed.blockerCode() != null && !failed.blockerCode().isBlank()
            ? failed.blockerCode()
            : (hasDelivered
                ? TaskBlockerCode.PARTIAL_DELIVERY.getCode()
                : TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode());
    return new DeliveryAssessment(verdict, items, requirements, safePartial, null, blocker);
  }

  private static DeliveryAssessment completedAssessment(
      AuthoritativeFacts facts,
      List<DeliveryItem> items,
      List<DeliveryRequirement> requirements,
      String candidateAnswer,
      boolean hasDelivered,
      boolean invalidCitations) {
    DeliveryAssessment committed = committedStop(facts, items, requirements);
    if (committed != null) {
      return committed;
    }
    String trailingBlocker = detectTrailingBlocker(facts, items);
    boolean allRequiredDelivered =
        items.stream().filter(DeliveryItem::required).allMatch(DeliveryItem::isDelivered);
    if (allRequiredDelivered && trailingBlocker == null && !invalidCitations) {
      return new DeliveryAssessment(
          DeliveryVerdict.COMPLETE, items, requirements, candidateAnswer, null, null);
    }
    DeliveryVerdict verdict =
        hasDelivered ? DeliveryVerdict.PARTIAL_DELIVERED : DeliveryVerdict.BLOCKED;
    String blocker =
        trailingBlocker != null
            ? trailingBlocker
            : invalidCitations
                ? TaskBlockerCode.ANSWER_CITATIONS_UNVERIFIED.getCode()
                : firstUnmetReason(items)
                    .orElse(
                        hasDelivered
                            ? TaskBlockerCode.PARTIAL_DELIVERY.getCode()
                            : TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode());
    String preservedAnswer = hasDelivered && facts.nextEdit().isEmpty() ? candidateAnswer : null;
    return new DeliveryAssessment(verdict, items, requirements, preservedAnswer, null, blocker);
  }

  private AuthoritativeFacts loadFacts(RunLease lease) {
    List<ProposalSummary> goalProposals =
        approvals.listForTask(lease.ownerId(), lease.taskId()).stream()
            .filter(p -> p.goalRevision() == lease.goalRevision())
            .toList();
    List<WorkspaceOutputView> outputs =
        workspaceOutputs.list(lease.ownerId(), lease.taskId(), lease.goalRevision());
    Optional<TavilyResearchJob> research;
    try {
      research = fence.fenced(lease, () -> tavilyResearch.find(lease));
    } catch (RuntimeException leaseLost) {
      research = Optional.empty();
    }
    Set<String> readMaterialIds =
        materials.readMaterialIds(lease.ownerId(), lease.taskId(), lease.goalRevision());
    Optional<ProposalSummary> nextEdit =
        EditSegments.nextOpen(EditSegments.saved(goalProposals, lease.goalRevision()));
    return new AuthoritativeFacts(nextEdit, goalProposals, outputs, research, readMaterialIds);
  }

  private RequirementBundle collectRequirementsAndEvidence(
      RunInput input,
      AuthoritativeFacts facts,
      String candidateAnswer,
      List<DeliveryEvidence> extraEvidence) {
    RunLease lease = input.lease();
    List<DeliveryRequirement> requirements = new ArrayList<>(requirementsFor(input));
    List<DeliveryEvidence> evidence = new ArrayList<>();
    for (DeliveryEvidence item : extraEvidence) {
      if (!(item instanceof AnswerEvidence)
          && !(item instanceof PublishedOutputEvidence)
          && !(item instanceof DraftOutputEvidence)) {
        evidence.add(item);
      }
    }

    // 1. 归集所有已正式发布的工作区产物；确保已发布产物独立呈现为 DELIVERED，不受后续步骤成败影响。
    collectOutputEvidence(lease, facts.outputs(), requirements, evidence);

    // 2. 归集本目标修订下的正式提案与操作回执证据。
    collectProposalEvidence(lease, facts.proposals(), requirements, evidence);

    // 3. 校验候选答复中的材料引用是否全部具备阅读溯源记录，构造答复证据。
    Set<String> missing = ResearchPolicy.missingCitations(candidateAnswer, facts.readMaterialIds());
    if (candidateAnswer != null && !candidateAnswer.isBlank()) {
      evidence.add(new AnswerEvidence(null, candidateAnswer, missing.isEmpty()));
    }
    return new RequirementBundle(List.copyOf(requirements), List.copyOf(evidence), missing);
  }

  private static void collectOutputEvidence(
      RunLease lease,
      List<WorkspaceOutputView> outputs,
      List<DeliveryRequirement> requirements,
      List<DeliveryEvidence> evidence) {
    List<OutputRequirement> expected =
        requirements.stream()
            .filter(OutputRequirement.class::isInstance)
            .map(OutputRequirement.class::cast)
            .sorted(
                Comparator.comparing(OutputRequirement::required)
                    .reversed()
                    .thenComparingInt(TaskDelivery::outputMatchOrder))
            .toList();
    Set<String> assigned = new LinkedHashSet<>();
    for (OutputRequirement requirement : expected) {
      Optional<WorkspaceOutputView> published =
          outputs.stream()
              .filter(TaskDelivery::isPublished)
              .filter(
                  out ->
                      !assigned.contains(out.id()) && requirement.matchesPath(out.relativePath()))
              .min(
                  Comparator.comparing(
                      out -> !out.relativePath().equals(requirement.expectedPath())));
      if (published.isPresent()) {
        WorkspaceOutputView out = published.get();
        assigned.add(out.id());
        evidence.add(
            new PublishedOutputEvidence(
                requirement.deliveryId(), outputRef(lease, out), out.fileName()));
        continue;
      }
      outputs.stream()
          .filter(out -> !isPublished(out) && !assigned.contains(out.id()))
          .filter(
              out ->
                  (requirement.expectedPath() != null
                          || requirement.expectedExtension() != null
                          || WorkspaceOutputs.ROLE_OUTPUT.equals(out.role()))
                      && requirement.matchesPath(out.relativePath()))
          .findFirst()
          .ifPresent(
              out -> {
                assigned.add(out.id());
                evidence.add(
                    new DraftOutputEvidence(requirement.deliveryId(), outputRef(lease, out)));
              });
    }
    for (WorkspaceOutputView out : outputs) {
      if (!isPublished(out) || assigned.contains(out.id())) {
        continue;
      }
      String deliveryId = deterministicId(lease, "output:" + out.relativePath());
      requirements.add(
          new OutputRequirement(
              deliveryId, lease.goalRevision(), out.fileName(), out.relativePath(), true));
      evidence.add(new PublishedOutputEvidence(deliveryId, outputRef(lease, out), out.fileName()));
    }
  }

  private static int outputMatchOrder(OutputRequirement requirement) {
    if (requirement.expectedPath() != null) {
      return requirement.expectedPath().contains("/") ? 0 : 1;
    }
    return requirement.expectedExtension() != null ? 2 : 3;
  }

  private static boolean isPublished(WorkspaceOutputView output) {
    return WorkspaceOutputs.SOURCE_EXPLICIT.equals(output.sourceKind());
  }

  private static OutputRef outputRef(RunLease lease, WorkspaceOutputView output) {
    return new OutputRef(
        lease.taskId(),
        output.id(),
        Math.max(1, output.version()),
        output.sha256(),
        output.relativePath());
  }

  private void collectProposalEvidence(
      RunLease lease,
      List<ProposalSummary> proposals,
      List<DeliveryRequirement> requirements,
      List<DeliveryEvidence> evidence) {
    Map<String, DeliveryRequirement> byId = new LinkedHashMap<>();
    for (DeliveryRequirement req : requirements) {
      byId.put(req.deliveryId(), req);
    }
    for (ProposalSummary proposal : proposals) {
      ProposalKind kind = ProposalKind.fromCode(proposal.kind());
      ProposalStatus status = ProposalStatus.fromCode(proposal.status());
      if (kind == ProposalKind.USER_INPUT
          || kind == ProposalKind.MCP_ACCESS
          || status == ProposalStatus.CANCELLED
          || status == ProposalStatus.REJECTED
          || status == ProposalStatus.EXPIRED
          || status == ProposalStatus.CONFLICTED) {
        continue;
      }
      DeliveryRequirement matched =
          matchOrAppendProposalRequirement(lease, proposal, kind, requirements, byId);
      if (matched == null) {
        continue;
      }
      appendEvidenceForProposal(matched, proposal, kind, status, evidence);
    }
  }

  private DeliveryRequirement matchOrAppendProposalRequirement(
      RunLease lease,
      ProposalSummary proposal,
      ProposalKind kind,
      List<DeliveryRequirement> requirements,
      Map<String, DeliveryRequirement> byId) {
    if (proposal.deliveryId() != null && byId.containsKey(proposal.deliveryId())) {
      return byId.get(proposal.deliveryId());
    }
    for (DeliveryRequirement req : requirements) {
      if (kind == ProposalKind.DOCUMENT_EDIT
          && req instanceof EditRequirement editReq
          && editReq.documentId().equals(proposal.targetId())) {
        return editReq;
      }
      if (kind == ProposalKind.DOCUMENT_CREATE && req instanceof CreateDocumentRequirement) {
        return req;
      }
      if (kind == ProposalKind.CAPTURE_NOTE && req instanceof CaptureRequirement) {
        return req;
      }
      if (kind == ProposalKind.MCP_ACTION && req instanceof ActionRequirement) {
        return req;
      }
    }
    String deliveryId =
        proposal.deliveryId() != null && !proposal.deliveryId().isBlank()
            ? proposal.deliveryId()
            : deterministicId(lease, "proposal:" + proposal.id());
    String label =
        proposal.summary() != null && !proposal.summary().isBlank()
            ? proposal.summary()
            : kind.getDesc();
    DeliveryRequirement dynamic =
        switch (kind) {
          case DOCUMENT_EDIT ->
              EditRequirement.builder()
                  .deliveryId(deliveryId)
                  .goalRevision(lease.goalRevision())
                  .label(label)
                  .documentId(proposal.targetId())
                  .baseRevision(Math.max(0L, proposal.baseRevision()))
                  .required(true)
                  .build();
          case DOCUMENT_CREATE ->
              new CreateDocumentRequirement(deliveryId, lease.goalRevision(), label, true);
          case CAPTURE_NOTE ->
              new CaptureRequirement(deliveryId, lease.goalRevision(), label, true);
          case MCP_ACTION ->
              ActionRequirement.builder()
                  .deliveryId(deliveryId)
                  .goalRevision(lease.goalRevision())
                  .label(label)
                  .required(true)
                  .build();
          case USER_INPUT, MCP_ACCESS -> null;
        };
    if (dynamic != null) {
      requirements.add(dynamic);
      byId.put(dynamic.deliveryId(), dynamic);
    }
    return dynamic;
  }

  private void appendEvidenceForProposal(
      DeliveryRequirement matched,
      ProposalSummary proposal,
      ProposalKind kind,
      ProposalStatus status,
      List<DeliveryEvidence> evidence) {
    OperationReceipt receipt = proposal.receipt();
    boolean applied = status == ProposalStatus.APPLIED && receipt != null;
    if (kind == ProposalKind.DOCUMENT_EDIT && matched instanceof EditRequirement editReq) {
      if (applied && receipt.revision() > editReq.baseRevision()) {
        evidence.add(new SavedEditEvidence(editReq, receipt.revision(), receipt.operationId()));
      } else {
        evidence.add(
            new PreparedEditEvidence(
                editReq.deliveryId(), proposal.id(), proposal.status(), editReq.documentId()));
      }
      return;
    }
    if (kind == ProposalKind.DOCUMENT_CREATE) {
      if (applied) {
        DocumentRef ref = new DocumentRef(receipt.targetId(), Math.max(0L, receipt.revision()));
        evidence.add(new CreatedDocumentEvidence(matched.deliveryId(), ref, receipt.operationId()));
      } else {
        evidence.add(
            new PreparedDocumentEvidence(matched.deliveryId(), proposal.id(), proposal.status()));
      }
      return;
    }
    if (kind == ProposalKind.CAPTURE_NOTE) {
      if (applied) {
        CaptureRef ref = new CaptureRef(receipt.targetId(), Math.max(0L, receipt.revision()));
        evidence.add(new SavedCaptureEvidence(matched.deliveryId(), ref, receipt.operationId()));
      } else {
        evidence.add(
            new PreparedCaptureEvidence(matched.deliveryId(), proposal.id(), proposal.status()));
      }
      return;
    }
    if (kind == ProposalKind.MCP_ACTION) {
      if (applied) {
        ProposalRef ref = new ProposalRef(proposal.id(), proposal.kind(), proposal.targetId());
        evidence.add(new ExecutedActionEvidence(matched.deliveryId(), ref, receipt.operationId()));
      } else if (status == ProposalStatus.EXECUTING || status == ProposalStatus.UNKNOWN) {
        String opId = receipt == null ? proposal.id() : receipt.operationId();
        evidence.add(
            new UnknownActionEvidence(
                matched.deliveryId(), proposal.id(), opId, "外部操作正在执行或结果待核实。"));
      } else if (status == ProposalStatus.PENDING) {
        evidence.add(
            new PendingActionEvidence(
                matched.deliveryId(), proposal.id(), proposal.kind(), proposal.targetId()));
      }
    }
  }

  private static List<DeliveryItem> evaluateAll(
      List<DeliveryRequirement> requirements, List<DeliveryEvidence> evidence) {
    List<DeliveryItem> items = new ArrayList<>(requirements.size());
    for (DeliveryRequirement requirement : requirements) {
      items.add(requirement.evaluate(evidence));
    }
    return List.copyOf(items);
  }

  private static String detectTrailingBlocker(AuthoritativeFacts facts, List<DeliveryItem> items) {
    if (facts.researchJob().isPresent()
        && facts.researchJob().get().state() != TavilyResearchState.COMPLETED) {
      TavilyResearchState state = facts.researchJob().get().state();
      return state == TavilyResearchState.UNKNOWN
          ? TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode()
          : TaskBlockerCode.RESEARCH_CHECK_FAILED.getCode();
    }
    return facts.nextEdit().isPresent() ? TaskBlockerCode.PARTIAL_DELIVERY.getCode() : null;
  }

  private static Optional<String> firstUnmetReason(List<DeliveryItem> items) {
    for (DeliveryItem item : items) {
      if (item.required()
          && !item.isDelivered()
          && item.reason() != null
          && !item.reason().isBlank()) {
        return Optional.of(item.reason());
      }
    }
    return Optional.empty();
  }

  private static boolean isResearchInProgress(TavilyResearchState state) {
    return state == TavilyResearchState.PREPARED || state == TavilyResearchState.SUBMITTED;
  }

  private static String extractAnswer(EngineRunResult result) {
    if (result instanceof EngineRunResult.Completed completed) {
      return completed.candidateAnswer();
    }
    if (result instanceof EngineRunResult.Failed failed) {
      return failed.partialAnswer();
    }
    return null;
  }

  private static String deterministicId(RunLease lease, String suffix) {
    String seed = lease.taskId() + ":g" + lease.goalRevision() + ":" + suffix;
    return UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
  }

  /**
   * 评估阶段从持久化存储聚合的当前目标修订权威事实集合。
   *
   * @param nextEdit 当前目标中尚有下一段的正式编辑回执
   * @param proposals 本目标修订下的审批及交互提案列表
   * @param outputs 本目标修订下已记录的工作区产物列表
   * @param researchJob 本目标修订下的联网研究任务记录（可选）
   * @param readMaterialIds 具备阅读证据的全部材料标识集合（含跨任务溯源）
   */
  private record AuthoritativeFacts(
      Optional<ProposalSummary> nextEdit,
      List<ProposalSummary> proposals,
      List<WorkspaceOutputView> outputs,
      Optional<TavilyResearchJob> researchJob,
      Set<String> readMaterialIds) {}

  /**
   * 合并初始要求、动态产物/提案要求及对应权威证据的评估输入包。
   *
   * @param requirements 生效交付要求列表
   * @param evidence 汇总的权威证据列表
   * @param missingCitations 当前候选答复中缺少阅读证据的材料标识
   */
  private record RequirementBundle(
      List<DeliveryRequirement> requirements,
      List<DeliveryEvidence> evidence,
      Set<String> missingCitations) {}
}
