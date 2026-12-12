package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.conversation.CitationHandleResolver;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.DeliveryEvidenceCollector.AuthoritativeFacts;
import com.donts.backend.agent.application.execution.DeliveryEvidenceCollector.RequirementBundle;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryEvidence;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * 基于持久化权威事实的逐项交付评估服务；统一接管旧版 CandidateSettlement 收口判断。
 * 核心产品原则：已正式发布的工作区产物或已落地的业务回执保持 DELIVERED，后续步骤失败时进入 PARTIAL_DELIVERED 而非丢弃已完成成果。
 */
@Service
public class TaskDelivery {
  /**
   * 任务与交付要求存储端口。
   */
  private final TaskStore tasks;

  /**
   * 审批提案与正式回执查询端口。
   */
  private final ApprovalStore approvals;

  /**
   * 工作区产物存储端口。
   */
  private final WorkspaceOutputStore workspaceOutputs;

  /**
   * 冻结材料及跨任务阅读溯源端口。
   */
  private final TaskMaterialStore materials;

  /**
   * 可选注入的会话存储端口，用于将模型输出的短句柄材料引用规范化为权威 UUID。
   */
  private final ObjectProvider<ConversationStore> conversations;

  /**
   * 可选注入的统一短句柄引用解析器，支持将已核验阅读/创作的 m/d/c 短句柄展开为权威材料 UUID。
   */
  private final ObjectProvider<CitationHandleResolver> citationResolvers;

  @Autowired
  public TaskDelivery(
      TaskStore tasks,
      ApprovalStore approvals,
      WorkspaceOutputStore workspaceOutputs,
      TaskMaterialStore materials,
      ObjectProvider<ConversationStore> conversations,
      ObjectProvider<CitationHandleResolver> citationResolvers) {
    this.tasks = tasks;
    this.approvals = approvals;
    this.workspaceOutputs = workspaceOutputs;
    this.materials = materials;
    this.conversations = conversations;
    this.citationResolvers = citationResolvers;
  }

  public TaskDelivery(
      TaskStore tasks,
      ApprovalStore approvals,
      WorkspaceOutputStore workspaceOutputs,
      TaskMaterialStore materials,
      ObjectProvider<ConversationStore> conversations) {
    this(tasks, approvals, workspaceOutputs, materials, conversations, null);
  }

  public TaskDelivery(
      TaskStore tasks,
      ApprovalStore approvals,
      WorkspaceOutputStore workspaceOutputs,
      TaskMaterialStore materials) {
    this(tasks, approvals, workspaceOutputs, materials, null, null);
  }

  /**
   * 确保当前目标修订至少存在一组明确的交付要求；缺失时按工作流类型或默认答复要求持久化初始化。
   *
   * @param input 不可变运行输入
   * @return 当前生效的交付要求列表
   */
  public List<DeliveryRequirement> ensureRequirements(RunInput input) {
    List<DeliveryRequirement> requirements = DeliveryEvidenceCollector.requirementsFor(input);
    if (!requirements.equals(input.deliveryRequirements())) {
      RunLease lease = input.lease();
      tasks.saveInitialDeliveries(
          lease.ownerId(), lease.taskId(), lease.goalRevision(), requirements);
    }
    return requirements;
  }

  /**
   * 运行中阶段性交付核验：供 AgentEngine 在模型返回候选答复前检查是否存在未提交候选、未完研究或缺失必选项。
   *
   * @param input 当前运行输入
   * @param candidateAnswer 已完整返回的候选答复；查询异常后的停机事实时为空
   * @return 运行中交付评估结论（存在可补做缺口时返回 NEEDS_WORK 及精准指令）
   */
  public DeliveryProgress assessProgress(RunInput input, String candidateAnswer) {
    String canonical = canonicalize(input, candidateAnswer);
    Map<String, String> handleToId = loadHandleToMaterialId(input.lease());
    AuthoritativeFacts facts = loadFacts(input, handleToId);
    RequirementBundle bundle =
        DeliveryEvidenceCollector.collect(input, facts, canonical, List.of());
    return DeliveryVerdictResolver.assessProgress(facts, bundle);
  }

  /**
   * 执行结束后的权威最终交付评估；所有已完成交付项（如已发布工作区产物、已落库回执）独立保留 DELIVERED 状态。
   *
   * @param input 不可变运行输入
   * @param engineResult 引擎或工作流返回的封闭结果
   * @return 权威交付评估结论
   */
  public DeliveryAssessment assess(RunInput input, EngineRunResult engineResult) {
    String candidateAnswer =
        canonicalize(input, DeliveryVerdictResolver.extractAnswer(engineResult));
    Map<String, String> handleToId = loadHandleToMaterialId(input.lease());
    AuthoritativeFacts facts = loadFacts(input, handleToId);
    List<DeliveryEvidence> extraEvidence =
        engineResult instanceof EngineRunResult.Completed completed
            ? completed.evidence()
            : List.of();
    RequirementBundle bundle =
        DeliveryEvidenceCollector.collect(input, facts, candidateAnswer, extraEvidence);
    return DeliveryVerdictResolver.assessFinal(facts, bundle, engineResult, candidateAnswer);
  }

  private Map<String, String> loadHandleToMaterialId(RunLease lease) {
    ConversationStore store = conversations == null ? null : conversations.getIfAvailable();
    if (store == null || lease.conversationId() == null) {
      return Map.of();
    }
    Map<String, String> map = store.findMaterialHandleMap(lease.ownerId(), lease.conversationId());
    return map == null ? Map.of() : map;
  }

  private String canonicalize(RunInput input, String answer) {
    if (StringUtils.isEmpty(answer)
        || !MaterialCitationCanonicalizer.containsCanonicalizableScheme(answer)) {
      return answer;
    }
    CitationHandleResolver resolver =
        citationResolvers == null ? null : citationResolvers.getIfAvailable();
    if (resolver != null) {
      return MaterialCitationCanonicalizer.canonicalizeMarkdown(
          answer,
          resolver.liveResolver(input.lease(), input.visibleRefs()),
          resolver.liveInlineRefResolver(input.lease(), input.visibleRefs()));
    }
    ConversationStore convStore = conversations == null ? null : conversations.getIfAvailable();
    Map<String, String> handleToId = loadHandleToMaterialId(input.lease());
    Function<String, String> materialResolver =
        handleToId.isEmpty() ? null : handle -> handleToId.get(handle.toLowerCase(Locale.ROOT));
    Function<String, String> inlineRefResolver =
        convStore == null && input.visibleRefs().isEmpty()
            ? null
            : MaterialCitationCanonicalizer.liveInlineRefResolver(
                convStore,
                input.lease().ownerId(),
                input.lease().conversationId(),
                input.visibleRefs());
    if (materialResolver == null && inlineRefResolver == null) {
      return answer;
    }
    return MaterialCitationCanonicalizer.canonicalizeMarkdown(
        answer, materialResolver, inlineRefResolver);
  }

  /** 已有回执同时供模型和结算使用，未确认的历史提案不能证明交付。 */
  List<DeliveryItem> completedTargets(RunInput input) {
    if (input.capabilities() == null
        || input.capabilities().executionInputs().deliveries().isEmpty()) {
      return List.of();
    }
    AuthoritativeFacts facts = loadFacts(input, Map.of());
    RequirementBundle bundle = DeliveryEvidenceCollector.collect(input, facts, null, List.of());
    return input.deliveryRequirements().stream()
        .map(item -> item.evaluate(bundle.evidence()))
        .filter(DeliveryItem::isDelivered)
        .toList();
  }

  private AuthoritativeFacts loadFacts(RunInput input, Map<String, String> handleToId) {
    RunLease lease = input.lease();
    // 只有显式目标的标识跨修订稳定。旧的动态操作、未决提案和旧回答都不进入本轮。
    Set<String> targets =
        input.deliveryRequirements().stream()
            .map(DeliveryRequirement::deliveryId)
            .collect(java.util.stream.Collectors.toSet());
    List<ProposalSummary> goalProposals =
        approvals.listForTask(lease.ownerId(), lease.taskId()).stream()
            .filter(
                p ->
                    p.goalRevision() == lease.goalRevision()
                        || (p.goalRevision() < lease.goalRevision()
                            && p.deliveryId() != null
                            && targets.contains(p.deliveryId())
                            && ProposalStatus.APPLIED.getCode().equals(p.status())))
            .toList();
    List<WorkspaceOutputView> outputs =
        workspaceOutputs.list(lease.ownerId(), lease.taskId(), lease.goalRevision());
    if (lease.goalRevision() > 1) {
      List<String> paths =
          input.deliveryRequirements().stream()
              .filter(OutputRequirement.class::isInstance)
              .map(OutputRequirement.class::cast)
              .map(OutputRequirement::expectedPath)
              .toList();
      if (!paths.isEmpty()) {
        List<WorkspaceOutputView> previous =
            workspaceOutputs.publishedBefore(
                lease.ownerId(), lease.taskId(), lease.goalRevision(), paths);
        outputs = java.util.stream.Stream.concat(outputs.stream(), previous.stream()).toList();
      }
    }
    Set<String> readMaterialIds =
        materials.readMaterialIds(lease.ownerId(), lease.taskId(), lease.goalRevision());
    Optional<ProposalSummary> nextEdit =
        EditSegments.nextOpen(EditSegments.saved(goalProposals, lease.goalRevision()));
    Map<String, String> idToHandle = new LinkedHashMap<>(handleToId.size());
    for (Map.Entry<String, String> entry : handleToId.entrySet()) {
      idToHandle.putIfAbsent(entry.getValue(), entry.getKey());
    }
    return new AuthoritativeFacts(
        nextEdit, goalProposals, outputs, readMaterialIds, Map.copyOf(idToHandle));
  }
}
