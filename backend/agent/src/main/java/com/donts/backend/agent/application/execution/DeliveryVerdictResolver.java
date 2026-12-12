package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.execution.DeliveryEvidenceCollector.AuthoritativeFacts;
import com.donts.backend.agent.application.execution.DeliveryEvidenceCollector.RequirementBundle;
import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryEvidence;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryKind;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DeliveryVerdict;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 交付项评估、运行中缺口诊断与最终裁决协作者；确保已发布的正式产物与已落地回执在后续失败时独立保留为 PARTIAL_DELIVERED。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class DeliveryVerdictResolver {
  /**
   * 冻结材料标识正则，用于防止任意非 UUID 链接文本回注到系统修复指令中。
   */
  private static final Pattern MATERIAL_UUID =
      Pattern.compile("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");

  /** 中文顿号列表分隔符。 */
  private static final String LIST_SEPARATOR = "、";

  /** 单条修复指引最多列举的异常引用标识数量上限。 */
  private static final int MAX_LISTED_CITATIONS = 20;

  /** 修复指引统一句首前缀。 */
  private static final String REPAIR_PREFIX = "上一答复中有 ";

  /** 合法可引用短句柄示例文案。 */
  private static final String VALID_HANDLE_EXAMPLES = "m1、d1、c1";

  /** 中文并列连接词。 */
  private static final String OR_SEPARATOR = " 或 ";

  /**
   * 评估执行中阶段的交付进展，并在存在未完分段、缺失必选交付或未核实引用时生成补做指引。
   *
   * @param facts 当前目标修订持久化权威事实
   * @param bundle 生效要求与权威证据汇总包
   * @return 阶段性交付核验结论
   */
  static DeliveryProgress assessProgress(AuthoritativeFacts facts, RequirementBundle bundle) {
    List<DeliveryItem> items = evaluateAll(bundle.requirements(), bundle.evidence());

    // 1. 已派发且结果未知的操作与待确认提案先行收口，禁止向模型继续发起补做。
    DeliveryAssessment committed = committedStop(facts, items, bundle.requirements());
    if (committed != null) {
      return new DeliveryProgress(
          committed.verdict(), null, committed.blockerCode(), !bundle.missingCitations().isEmpty());
    }

    // 2. 依次检查未完编辑段、缺失必选产物/回执与缺失阅读证据的材料引用。
    String work = outstandingWork(facts, items);
    if (!bundle.missingCitations().isEmpty()) {
      String repair = citationRepair(bundle.missingCitations(), facts.materialIdToHandle());
      return new DeliveryProgress(
          DeliveryVerdict.NEEDS_WORK, work == null ? repair : work + "\n" + repair, null, true);
    }
    return new DeliveryProgress(
        work == null ? DeliveryVerdict.COMPLETE : DeliveryVerdict.NEEDS_WORK, work, null, false);
  }

  /**
   * 根据引擎最终结果与权威证据做出最终交付裁决。
   *
   * @param facts 当前目标修订持久化权威事实
   * @param bundle 生效要求与权威证据汇总包
   * @param engineResult 引擎或工作流返回的封闭结果
   * @param candidateAnswer 候选答复或部分答复文本
   * @return 权威交付评估结论
   */
  static DeliveryAssessment assessFinal(
      AuthoritativeFacts facts,
      RequirementBundle bundle,
      EngineRunResult engineResult,
      String candidateAnswer) {
    List<DeliveryRequirement> requirements = bundle.requirements();
    List<DeliveryItem> items = evaluateAll(requirements, bundle.evidence());

    // 仅将实质性交付（工作区正式产物、已落地文档/摘录/外部动作回执）计为“部分已交付”，
    // 防止模型在后续阻塞或遗留未决作品时仅凭说明性文字误判为 PARTIAL_DELIVERED。
    boolean hasDelivered = hasSubstantiveDelivery(items);
    String verifiedAnswer = bundle.missingCitations().isEmpty() ? candidateAnswer : null;

    // 1. 分支一：明确等待用户审批或澄清回复。
    if (engineResult instanceof EngineRunResult.PausedForDecision) {
      return new DeliveryAssessment(
          DeliveryVerdict.AWAITING_DECISION, items, requirements, null, null, null);
    }
    // 2. 分支二：外部操作结果未知，保留所有已完成交付项并阻止自动重放。
    if (engineResult instanceof EngineRunResult.OutcomeUnknown) {
      return unknownAssessment(items, requirements, hasDelivered);
    }
    // 3. 分支三：后续执行失败；若有已交付产物或回执则进入 PARTIAL_DELIVERED，绝不抹除已完成成果。
    if (engineResult instanceof EngineRunResult.Failed failed) {
      DeliveryAssessment committed =
          TaskBlockerCode.isModelFailure(failed.blockerCode())
              ? committedStop(facts, items, requirements)
              : null;
      return committed != null
          ? committed
          : failedAssessment(failed, items, requirements, verifiedAnswer, hasDelivered);
    }
    // 4. 分支四：执行循环正常结束，按全部权威交付项与挂起约束做最终裁决。
    return completedAssessment(
        facts,
        items,
        requirements,
        verifiedAnswer,
        hasDelivered,
        !bundle.missingCitations().isEmpty());
  }

  /**
   * 从封闭引擎执行结果提取候选答复或部分答复文本。
   *
   * @param result 引擎或工作流执行结果
   * @return 候选文本，不存在时返回 null
   */
  static String extractAnswer(EngineRunResult result) {
    if (result instanceof EngineRunResult.Completed completed) {
      return completed.candidateAnswer();
    }
    if (result instanceof EngineRunResult.Failed failed) {
      return failed.partialAnswer();
    }
    return null;
  }

  private static String citationRepair(
      Set<String> missing, Map<String, String> materialIdToHandle) {
    ClassifiedCitations classified = classifyMissingCitations(missing, materialIdToHandle);
    StringBuilder out = new StringBuilder();
    appendNonCitableRepair(out, classified.nonCitableRefs());
    appendUnresolvedKnowledgeRepair(out, classified.unresolvedKnowledgeRefs());
    appendUnknownRepair(out, classified.unknown());
    appendUnreadRepair(out, classified.unread());
    appendMalformedRepair(out, classified.malformedCount());
    return out.toString();
  }

  private static ClassifiedCitations classifyMissingCitations(
      Set<String> missing, Map<String, String> materialIdToHandle) {
    Map<String, String> known = materialIdToHandle == null ? Map.of() : materialIdToHandle;
    Set<String> unread = new LinkedHashSet<>();
    Set<String> unknown = new LinkedHashSet<>();
    Set<String> unresolvedKnowledge = new LinkedHashSet<>();
    Set<String> nonCitable = new LinkedHashSet<>();
    int malformedCount = 0;

    for (String raw : missing) {
      String id = raw == null ? "" : raw.strip();
      String knownHandle = findKnownHandle(known, id);
      if (knownHandle != null) {
        unread.add(knownHandle + " (" + id + ")");
        continue;
      }
      if (MATERIAL_UUID.matcher(id).matches()) {
        if (known.isEmpty()) {
          unread.add(id);
        } else {
          unknown.add(id);
        }
        continue;
      }
      Optional<WorkRefType> refType = WorkRefType.fromHandle(id);
      if (refType.isPresent()) {
        String normalized = id.toLowerCase(Locale.ROOT);
        switch (refType.get()) {
          case MATERIAL -> unknown.add(normalized);
          case DOCUMENT, CAPTURE -> unresolvedKnowledge.add(normalized);
          case OUTPUT, PROPOSAL, TASK -> nonCitable.add(normalized);
        }
        continue;
      }
      malformedCount++;
    }
    return new ClassifiedCitations(
        List.copyOf(unread),
        List.copyOf(unknown),
        List.copyOf(unresolvedKnowledge),
        List.copyOf(nonCitable),
        malformedCount);
  }

  private static String findKnownHandle(Map<String, String> known, String id) {
    String exact = known.get(id);
    if (exact != null) {
      return exact;
    }
    return known.get(id.toLowerCase(Locale.ROOT));
  }

  private static void appendNonCitableRepair(StringBuilder out, List<String> nonCitable) {
    if (nonCitable.isEmpty()) {
      return;
    }
    appendRepairLine(out);
    String listed = joinCapped(nonCitable);
    out.append(REPAIR_PREFIX)
        .append(nonCitable.size())
        .append(" 个引用指向工作区产物、提案或任务句柄（")
        .append(listed)
        .append("），它们不是可引用的 ")
        .append(MaterialCitationCanonicalizer.MATERIAL_SCHEME)
        .append(" 知识来源链接。请删去 ")
        .append(MaterialCitationCanonicalizer.MATERIAL_SCHEME)
        .append(" 链接语法，直接以纯文本提及这些对象即可。");
  }

  private static void appendUnresolvedKnowledgeRepair(
      StringBuilder out, List<String> unresolvedKnowledge) {
    if (unresolvedKnowledge.isEmpty()) {
      return;
    }
    appendRepairLine(out);
    String listed = joinCapped(unresolvedKnowledge);
    out.append(REPAIR_PREFIX)
        .append(unresolvedKnowledge.size())
        .append(" 个文档或收集卡片引用缺少本会话阅读或编辑证据，或在本会话中不存在：")
        .append(listed)
        .append("。请先调用 ")
        .append(AgentToolNames.READ_DOC)
        .append(OR_SEPARATOR)
        .append(AgentToolNames.READ_REF)
        .append(" 读取正文核实后再引用；若未读取或无需引用，请删除对应链接。");
  }

  private static void appendUnknownRepair(StringBuilder out, List<String> unknown) {
    if (unknown.isEmpty()) {
      return;
    }
    appendRepairLine(out);
    String listed = joinCapped(unknown);
    out.append(REPAIR_PREFIX)
        .append(unknown.size())
        .append(" 个材料引用标识在本会话中不存在或拼写有误：")
        .append(listed)
        .append("。请直接核对工作集或工具返回的短句柄（如 ")
        .append(VALID_HANDLE_EXAMPLES)
        .append("），切勿手改或编造标识；无法核实时删去对应引用。");
  }

  private static void appendUnreadRepair(StringBuilder out, List<String> unread) {
    if (unread.isEmpty()) {
      return;
    }
    appendRepairLine(out);
    String listed = joinCapped(unread);
    out.append(REPAIR_PREFIX)
        .append(unread.size())
        .append(" 个材料引用缺少本轮阅读证据：")
        .append(listed)
        .append(
            "。请从工作集或按需加载的 workspace(action=\"references_list\", refType=\"material\") 取得匹配的 handle，用 ")
        .append(AgentToolNames.READ_REF)
        .append(" 读取正文。若已知来源文章或收集卡片，可用 ")
        .append(AgentToolNames.READ_DOC)
        .append("(documentId) 或 ")
        .append(AgentToolNames.READ_REF)
        .append("(captureId) 读取。按工具或工作集返回的短句柄引用能支持结论的正文。无法核实时，删除对应引用并收窄结论或说明缺口。");
  }

  private static void appendMalformedRepair(StringBuilder out, int malformedCount) {
    if (malformedCount <= 0) {
      return;
    }
    appendRepairLine(out);
    out.append(REPAIR_PREFIX)
        .append(malformedCount)
        .append(" 个材料引用目标格式无效（不是合法的短句柄 ")
        .append(VALID_HANDLE_EXAMPLES)
        .append(" 或材料 UUID，出于安全策略不回显原始目标）。请改用工作集或工具返回的有效短句柄，并通过 ")
        .append(AgentToolNames.READ_DOC)
        .append(OR_SEPARATOR)
        .append(AgentToolNames.READ_REF)
        .append(" 核实正文；无法核实时删去对应引用。");
  }

  private static void appendRepairLine(StringBuilder out) {
    if (!out.isEmpty()) {
      out.append('\n');
    }
  }

  private static String joinCapped(List<String> values) {
    List<String> capped = values.stream().limit(MAX_LISTED_CITATIONS).toList();
    return String.join(LIST_SEPARATOR, capped);
  }

  private static String outstandingWork(AuthoritativeFacts facts, List<DeliveryItem> items) {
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
      return "以下必选交付项尚未完成，请补齐后再结束回答：" + String.join(LIST_SEPARATOR, missingLabels) + "。";
    }
    return null;
  }

  private static DeliveryAssessment committedStop(
      AuthoritativeFacts facts, List<DeliveryItem> items, List<DeliveryRequirement> requirements) {
    boolean unresolvedWrite =
        facts.proposals().stream()
            .anyMatch(
                p ->
                    ProposalStatus.UNKNOWN.getCode().equals(p.status())
                        || ProposalStatus.EXECUTING.getCode().equals(p.status()));
    if (unresolvedWrite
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
        hasDelivered && StringUtils.isNotBlank(candidateAnswer) ? candidateAnswer : null;
    String fallbackBlocker =
        hasDelivered
            ? TaskBlockerCode.PARTIAL_DELIVERY.getCode()
            : TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode();
    String blocker = StringUtils.defaultIfBlank(failed.blockerCode(), fallbackBlocker);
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
    String trailingBlocker = detectTrailingBlocker(facts);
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
    // 缺少必选回执时仅呈现已核验的交付项，不能把“都完成了”作为部分成功答复。
    String preservedAnswer =
        allRequiredDelivered && hasDelivered && facts.nextEdit().isEmpty() ? candidateAnswer : null;
    return new DeliveryAssessment(verdict, items, requirements, preservedAnswer, null, blocker);
  }

  private static List<DeliveryItem> evaluateAll(
      List<DeliveryRequirement> requirements, List<DeliveryEvidence> evidence) {
    List<DeliveryItem> items = new ArrayList<>(requirements.size());
    for (DeliveryRequirement requirement : requirements) {
      items.add(requirement.evaluate(evidence));
    }
    return List.copyOf(items);
  }

  private static String detectTrailingBlocker(AuthoritativeFacts facts) {
    return facts.nextEdit().isPresent() ? TaskBlockerCode.PARTIAL_DELIVERY.getCode() : null;
  }

  private static Optional<String> firstUnmetReason(List<DeliveryItem> items) {
    for (DeliveryItem item : items) {
      if (item.required() && !item.isDelivered() && StringUtils.isNotBlank(item.reason())) {
        return Optional.of(item.reason());
      }
    }
    return Optional.empty();
  }

  /**
   * 穷尽归类后的未通过核验引用集合，确保每个异常引用都落入明确分类而不静默丢失。
   *
   * @param unread 本会话已知但当前轮次尚未读取的材料标识列表
   * @param unknown 本会话不存在的材料短句柄（{@code m<n>}）或未知材料 UUID 列表
   * @param unresolvedKnowledgeRefs 未能解析为已读材料的文档或收集卡片短句柄（{@code d<n>}/{@code c<n>}）列表
   * @param nonCitableRefs 误写入材料链接的产物、提案或任务短句柄（{@code o<n>}/{@code p<n>}/{@code t<n>}）列表
   * @param malformedCount 不符合 UUID 或 6 类工作引用短句柄格式的异常目标数量（不回显原始文本以防提示注入）
   */
  private record ClassifiedCitations(
      List<String> unread,
      List<String> unknown,
      List<String> unresolvedKnowledgeRefs,
      List<String> nonCitableRefs,
      int malformedCount) {}
}
