package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.ActionRequirement;
import com.donts.backend.agent.domain.task.model.AnswerEvidence;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.CaptureRequirement;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.CreatedDocumentEvidence;
import com.donts.backend.agent.domain.task.model.DeliveryEvidence;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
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
import com.donts.backend.agent.domain.task.model.SystemActionRequirement;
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
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 交付要求推导与权威证据归集协作者；统一合并工作流要求、显式产物要求、正式提案回执与候选答复引用核验。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class DeliveryEvidenceCollector {

  /**
   * 推导当前目标修订生效的交付要求列表（优先复用已持久化要求，再补充目标声明的产物要求）。
   *
   * @param input 不可变运行输入
   * @return 生效的交付要求列表
   */
  static List<DeliveryRequirement> requirementsFor(RunInput input) {
    RunLease lease = input.lease();
    List<DeliveryRequirement> initial = input.deliveryRequirements();
    if (initial.isEmpty()) {
      initial = defaultRequirements(input);
    }
    return RequestedOutputs.declare(lease.taskId(), lease.goalRevision(), input.goal(), initial);
  }

  /**
   * 基于持久化权威事实、候选答复与附加证据汇总评估输入包。
   *
   * @param input 不可变运行输入
   * @param facts 当前目标修订持久化权威事实
   * @param candidateAnswer 候选答复或部分答复文本，可空
   * @param extraEvidence 引擎或工作流附带的额外证据列表
   * @return 生效交付要求、汇总证据与缺失阅读证据的材料 ID 集合
   */
  static RequirementBundle collect(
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
    if (StringUtils.isNotBlank(candidateAnswer)) {
      evidence.add(new AnswerEvidence(null, candidateAnswer, missing.isEmpty()));
    }
    return new RequirementBundle(List.copyOf(requirements), List.copyOf(evidence), missing);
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
                    .thenComparingInt(DeliveryEvidenceCollector::outputMatchOrder))
            .toList();
    Set<String> assigned = new LinkedHashSet<>();
    for (OutputRequirement requirement : expected) {
      Optional<WorkspaceOutputView> published =
          outputs.stream()
              .filter(DeliveryEvidenceCollector::isPublished)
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

  private static void collectProposalEvidence(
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

  private static DeliveryRequirement matchOrAppendProposalRequirement(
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
        StringUtils.isNotBlank(proposal.deliveryId())
            ? proposal.deliveryId()
            : deterministicId(lease, "proposal:" + proposal.id());
    String label = StringUtils.defaultIfBlank(proposal.summary(), kind.getDesc());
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
          case SYSTEM_ACTION ->
              SystemActionRequirement.builder()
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

  private static void appendEvidenceForProposal(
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
    if (kind == ProposalKind.MCP_ACTION || kind == ProposalKind.SYSTEM_ACTION) {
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
   * @param readMaterialIds 具备阅读证据的全部材料标识集合（含跨任务溯源）
   * @param materialIdToHandle 会话内已知材料 UUID 到短句柄的映射（用于精确区分未读材料与拼错/未知标识）
   */
  record AuthoritativeFacts(
      Optional<ProposalSummary> nextEdit,
      List<ProposalSummary> proposals,
      List<WorkspaceOutputView> outputs,
      Set<String> readMaterialIds,
      Map<String, String> materialIdToHandle) {}

  /**
   * 合并初始要求、动态产物/提案要求及对应权威证据的评估输入包。
   *
   * @param requirements 生效交付要求列表
   * @param evidence 汇总的权威证据列表
   * @param missingCitations 当前候选答复中缺少阅读证据的材料标识
   */
  record RequirementBundle(
      List<DeliveryRequirement> requirements,
      List<DeliveryEvidence> evidence,
      Set<String> missingCitations) {}
}
