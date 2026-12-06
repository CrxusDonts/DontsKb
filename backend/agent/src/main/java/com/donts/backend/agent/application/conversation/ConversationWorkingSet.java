package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.conversation.port.TaskContextFreezer;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.json.JsonUtils;
import com.google.common.base.Utf8;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * 从本人会话已持久业务事实构造强类型、有界且签发确定性短句柄（m1/d2/o3/c4/p5/t6）的可见工作集。
 */
@Component
@RequiredArgsConstructor
public class ConversationWorkingSet implements TaskContextFreezer {
  /** 单次运行上下文窗口内最多冻结的可见引用条目数。 */
  private static final int MAX_VISIBLE_REFS = 16;

  /** 单次运行冻结上下文的最大序列化 UTF-8 字节预算。 */
  private static final int MAX_SNAPSHOT_BYTES = 8192;

  /** 超出条目或字节上限时的中文省略说明。 */
  private static final String OMISSION_REASON = "对象数量或字节上限";

  /** 会话引用索引检索上限。 */
  private static final int CONVERSATION_REF_LIMIT = 200;

  /** 允许暴露给工作集的已决断或历史提案状态集合。 */
  private static final Set<String> VISIBLE_PROPOSAL_STATUSES =
      Set.of("applied", "rejected", "conflicted", "expired", "cancelled", "unknown");

  /** 本人会话的持久业务事实存储。 */
  private final ConversationWorkingSetStore store;

  /** 可选注入的会话引用索引存储，用于并入跨轮次登记的对象摘要。 */
  private final ObjectProvider<ConversationStore> conversations;

  /** 可选注入的会话压缩存储，用于在冻结历史窗口时应用最近压缩锚点。 */
  private final ObjectProvider<ConversationCompactionStore> compactions;

  @Override
  public HistoryWindow freezeHistory(String owner, String conversation, List<TaskView> tasks) {
    ConversationStore conversationStore =
        conversations == null ? null : conversations.getIfAvailable();
    ConversationCompactionStore compactionStore =
        compactions == null ? null : compactions.getIfAvailable();
    List<ConversationMessageView> prefix =
        conversationStore == null ? List.of() : conversationStore.forkHistory(owner, conversation);
    ConversationCompactionRecord latestCompaction =
        compactionStore == null
            ? null
            : compactionStore.findLatest(owner, conversation).orElse(null);
    return ConversationHistory.freeze(prefix, tasks, latestCompaction);
  }

  /**
   * 汇总会话内全部可信工作对象事实，按最近触达排序去重并签发确定性短句柄。
   *
   * @param owner 可信账号标识
   * @param conversation 会话标识
   * @return 有界可见工作引用快照
   */
  public ConversationContextSnapshot freeze(String owner, String conversation) {
    // 1. 汇集材料、提案、文档阅读、工作区产物及会话引用索引中的强类型事实。
    List<WorkRefSummary> summaries = new ArrayList<>();
    List<TaskView> tasks = store.tasks(owner, conversation);
    List<WorkRefSummary> materialFacts = store.materialFacts(owner, conversation);
    List<WorkRefSummary> productFacts = store.productFacts(owner, conversation);
    List<WorkRefSummary> outputFacts = store.outputFacts(owner, conversation);
    for (TaskView task : tasks) {
      addTaskFacts(
          summaries, task, materialFacts.isEmpty(), productFacts.isEmpty(), outputFacts.isEmpty());
    }
    summaries.addAll(materialFacts);
    summaries.addAll(productFacts);
    summaries.addAll(outputFacts);
    summaries.addAll(store.documentReads(owner, conversation));
    ConversationStore conversationStore =
        conversations == null ? null : conversations.getIfAvailable();
    Map<String, String> persistedHandles = new LinkedHashMap<>();
    if (conversationStore != null) {
      List<IndexedWorkRef> indexed =
          conversationStore.listIndexedReferences(
              owner, conversation, null, null, CONVERSATION_REF_LIMIT);
      for (IndexedWorkRef entry : indexed) {
        summaries.add(entry.summary());
        if (StringUtils.isNotBlank(entry.handle())) {
          persistedHandles.put(exactObjectKey(entry.summary().ref()), entry.handle());
        }
      }
    }

    // 2. 按触达时间升序排列并对同类型同对象键保留最新状态，同时继承既有 sourceUrl，避免覆盖外部链接。
    summaries.sort(
        Comparator.comparing(
            WorkRefSummary::touchedAt, Comparator.nullsFirst(Comparator.naturalOrder())));
    Map<String, WorkRefSummary> latest = new LinkedHashMap<>();
    for (WorkRefSummary summary : summaries) {
      String key = currentObjectKey(summary.ref());
      WorkRefSummary previous = latest.remove(key);
      WorkRefSummary merged =
          previous != null && summary.sourceUrl() == null && previous.sourceUrl() != null
              ? summary.toBuilder().sourceUrl(previous.sourceUrl()).build()
              : summary;
      latest.put(key, merged);
    }
    // 3. 在条目数和序列化字节预算内截选最近对象，优先复用会话内永久短句柄。
    return boundAndIssueHandles(new ArrayList<>(latest.values()), persistedHandles);
  }

  private static String exactObjectKey(WorkRef ref) {
    return ref.refType() + ":" + ref.objectKey();
  }

  // 最近工作集为每篇文章和卡片保留最后触达的一版；历史搜索仍可打开每个登记的修订。
  private static String currentObjectKey(WorkRef ref) {
    String object =
        switch (ref) {
          case DocumentRef doc -> doc.documentId();
          case CaptureRef capture -> capture.captureId();
          default -> ref.objectKey();
        };
    return ref.refType() + ":" + object;
  }

  @Override
  public FrozenConversationContext freezeForTask(
      String owner, String conversation, String task, long goalRevision, HistoryWindow history) {
    // 同一任务和目标修订恢复时复用第一次冻结的短句柄快照，保证断点前后句柄稳定。
    return store
        .frozen(owner, task, goalRevision)
        .orElseGet(
            () -> {
              ConversationContextSnapshot workingSet = freeze(owner, conversation);
              FrozenConversationContext context =
                  new FrozenConversationContext(history, workingSet);
              store.freeze(owner, task, goalRevision, context);
              return context;
            });
  }

  private void addTaskFacts(
      List<WorkRefSummary> summaries,
      TaskView task,
      boolean includeMaterials,
      boolean includeProducts,
      boolean includeOutputs) {
    if (task.goal() != null && !task.goal().isBlank()) {
      WorkRefSummary taskSummary =
          WorkRefSummary.builder()
              .ref(new TaskRef(task.id(), Math.max(1L, task.goalRevision())))
              .title(trimTitle(task.goal(), task.id()))
              .versionLabel("r" + Math.max(1L, task.goalRevision()))
              .status(task.status())
              .sourceTaskId(task.id())
              .goalRevision(task.goalRevision())
              .touchedAt(task.updatedAt())
              .build();
      summaries.add(taskSummary);
    }
    if (includeMaterials && task.materials() != null) {
      for (MaterialView material : task.materials()) {
        WorkRef ref = materialToRef(task.id(), material);
        WorkRefSummary fact =
            WorkRefSummary.builder()
                .ref(ref)
                .title(trimTitle(material.title(), material.id()))
                .versionLabel(material.revision() > 0 ? "r" + material.revision() : null)
                .sourceTaskId(task.id())
                .goalRevision(task.goalRevision())
                .touchedAt(task.updatedAt())
                .sourceUrl(material.sourceUrl())
                .build();
        summaries.add(fact);
      }
    }
    if (includeProducts && task.proposals() != null) {
      for (ProposalSummary proposal : task.proposals()) {
        if (ProposalKind.USER_INPUT.getCode().equals(proposal.kind())
            || ProposalKind.MCP_ACCESS.getCode().equals(proposal.kind())
            || !VISIBLE_PROPOSAL_STATUSES.contains(proposal.status())) {
          continue;
        }
        WorkRefSummary fact =
            WorkRefSummary.builder()
                .ref(new ProposalRef(proposal.id(), proposal.kind(), proposal.targetId()))
                .title(trimTitle(proposal.summary(), proposal.id()))
                .status(proposal.status())
                .sourceTaskId(task.id())
                .goalRevision(proposal.goalRevision())
                .touchedAt(task.updatedAt())
                .build();
        summaries.add(fact);
      }
    }
    if (includeOutputs && task.workspaceOutputs() != null) {
      for (WorkspaceOutputView output : task.workspaceOutputs()) {
        int version = Math.max(1, output.version());
        OutputRef ref =
            new OutputRef(task.id(), output.id(), version, output.sha256(), output.relativePath());
        WorkRefSummary fact =
            WorkRefSummary.builder()
                .ref(ref)
                .title(trimTitle(output.fileName(), output.relativePath()))
                .versionLabel("v" + version)
                .status(output.role())
                .sourceTaskId(task.id())
                .goalRevision(task.goalRevision())
                .touchedAt(output.updatedAt())
                .build();
        summaries.add(fact);
      }
    }
  }

  private static WorkRef materialToRef(String taskId, MaterialView material) {
    if (material.documentId() != null && !material.documentId().isBlank()) {
      return new DocumentRef(material.documentId(), Math.max(0L, material.revision()));
    }
    if (material.captureId() != null && !material.captureId().isBlank()) {
      return new CaptureRef(material.captureId(), Math.max(0L, material.revision()));
    }
    return new MaterialRef(taskId, material.id(), material.sha256());
  }

  private ConversationContextSnapshot boundAndIssueHandles(
      List<WorkRefSummary> ordered, Map<String, String> persistedHandles) {
    int omitted = 0;
    List<WorkRefSummary> selectedSummaries = new ArrayList<>();
    for (int i = ordered.size() - 1; i >= 0; i--) {
      WorkRefSummary entry = ordered.get(i);
      List<WorkRefSummary> candidateSummaries = new ArrayList<>(selectedSummaries);
      candidateSummaries.addFirst(entry);
      List<VisibleWorkRef> candidateVisible = issueHandles(candidateSummaries, persistedHandles);
      ConversationContextSnapshot probe =
          new ConversationContextSnapshot(candidateVisible, ordered.size(), OMISSION_REASON);
      if (selectedSummaries.size() < MAX_VISIBLE_REFS
          && Utf8.encodedLength(JsonUtils.toJson(probe)) <= MAX_SNAPSHOT_BYTES) {
        selectedSummaries = candidateSummaries;
      } else {
        omitted++;
      }
    }
    List<VisibleWorkRef> visible = issueHandles(selectedSummaries, persistedHandles);
    return new ConversationContextSnapshot(visible, omitted, omitted == 0 ? null : OMISSION_REASON);
  }

  private static List<VisibleWorkRef> issueHandles(
      List<WorkRefSummary> summaries, Map<String, String> persistedHandles) {
    Set<String> used = new java.util.HashSet<>();
    for (WorkRefSummary summary : summaries) {
      String persisted = persistedHandles.get(exactObjectKey(summary.ref()));
      if (StringUtils.isNotBlank(persisted)) {
        used.add(persisted);
      }
    }
    Map<String, Integer> fallbackCounters = new LinkedHashMap<>();
    List<VisibleWorkRef> result = new ArrayList<>(summaries.size());
    for (WorkRefSummary summary : summaries) {
      String handle = persistedHandles.get(exactObjectKey(summary.ref()));
      if (StringUtils.isBlank(handle)) {
        String prefix = summary.ref().type().getHandlePrefix();
        int seq = fallbackCounters.getOrDefault(prefix, 0) + 1;
        while (used.contains(prefix + seq)) {
          seq++;
        }
        fallbackCounters.put(prefix, seq);
        handle = prefix + seq;
        used.add(handle);
      }
      VisibleWorkRef visible =
          VisibleWorkRef.builder()
              .handle(handle)
              .ref(summary.ref())
              .title(summary.title())
              .versionLabel(summary.versionLabel())
              .status(summary.status())
              .sourceTaskId(summary.sourceTaskId())
              .goalRevision(summary.goalRevision())
              .touchedAt(summary.touchedAt())
              .sourceUrl(summary.sourceUrl())
              .build();
      result.add(visible);
    }
    return List.copyOf(result);
  }

  private static String trimTitle(String raw, String fallback) {
    if (StringUtils.isBlank(raw)) {
      return fallback;
    }
    return StringUtils.left(raw.strip(), 160);
  }
}
