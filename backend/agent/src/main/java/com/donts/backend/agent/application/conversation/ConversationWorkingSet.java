package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactSummary;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.WorkingSetEntry;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.conversation.port.TaskContextFreezer;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 从本人会话已持久业务事实构造有界、不可授权的引用。 */
@Component
@RequiredArgsConstructor
public class ConversationWorkingSet implements TaskContextFreezer {
  /** 本人会话的持久业务事实。 */
  private final ConversationWorkingSetStore store;

  @Override
  public HistoryWindow freezeHistory(List<TaskView> tasks) {
    return ConversationHistory.freeze(tasks);
  }

  public ConversationContextSnapshot freeze(String owner, String conversation) {
    List<WorkingSetEntry> entries = new ArrayList<>();
    List<TaskView> tasks = store.tasks(owner, conversation);
    List<WorkingSetEntry> materialFacts = store.materialFacts(owner, conversation);
    List<WorkingSetEntry> productFacts = store.productFacts(owner, conversation);
    for (TaskView task : tasks) {
      addTaskFacts(entries, task, materialFacts.isEmpty(), productFacts.isEmpty());
    }
    entries.addAll(materialFacts);
    entries.addAll(productFacts);
    entries.addAll(store.documentReads(owner, conversation));
    entries.sort(
        java.util.Comparator.comparing(
            WorkingSetEntry::touchedAt,
            java.util.Comparator.nullsFirst(java.util.Comparator.naturalOrder())));
    Map<String, WorkingSetEntry> latest = new LinkedHashMap<>();
    for (WorkingSetEntry entry : entries) {
      String key = entry.kind() + ":" + entry.objectId();
      latest.remove(key);
      latest.put(key, entry);
    }
    return bound(new ArrayList<>(latest.values()));
  }

  /** 同一任务和目标修订恢复时复用第一次冻结结果。 */
  public com.donts.backend.agent.application.conversation.dto.FrozenConversationContext
      freezeForTask(
          String owner,
          String conversation,
          String task,
          long goalRevision,
          com.donts.backend.agent.domain.task.model.HistoryWindow history) {
    return store
        .frozen(owner, task, goalRevision)
        .orElseGet(
            () -> {
              com.donts.backend.agent.application.conversation.dto.FrozenConversationContext
                  context =
                      new com.donts.backend.agent.application.conversation.dto
                          .FrozenConversationContext(history, freeze(owner, conversation));
              store.freeze(owner, task, goalRevision, context);
              return context;
            });
  }

  private void addTaskFacts(
      List<WorkingSetEntry> entries,
      TaskView task,
      boolean includeMaterials,
      boolean includeProducts) {
    if (includeMaterials && task.materials() != null) {
      for (MaterialView material : task.materials()) {
        String kind =
            material.documentId() != null
                ? "document"
                : material.captureId() != null ? "capture" : "material";
        String identity =
            material.documentId() != null
                ? material.documentId()
                : material.captureId() != null ? material.captureId() : material.id();
        WorkingSetEntry fact =
            WorkingSetEntry.builder()
                .kind(kind)
                .objectId(identity)
                .title(material.title())
                .revision(material.revision())
                .taskId(task.id())
                .goalRevision(task.goalRevision())
                .materialId(material.id())
                .touchedAt(task.updatedAt())
                .build();
        entries.add(fact);
      }
    }
    if (includeProducts && task.proposals() != null) {
      for (ProposalSummary proposal : task.proposals()) {
        if (List.of("applied", "rejected", "conflicted", "expired", "cancelled")
            .contains(proposal.status())) {
          WorkingSetEntry fact =
              WorkingSetEntry.builder()
                  .kind("proposal")
                  .objectId(proposal.id())
                  .title(proposal.summary())
                  .proposalKind(proposal.kind())
                  .targetId(proposal.targetId())
                  .taskId(task.id())
                  .goalRevision(proposal.goalRevision())
                  .status(proposal.status())
                  .receiptId(proposal.receipt() == null ? null : proposal.receipt().operationId())
                  .touchedAt(task.updatedAt())
                  .build();
          entries.add(fact);
        }
      }
    }
    if (includeProducts && task.codeArtifacts() != null) {
      for (CodeArtifactSummary artifact : task.codeArtifacts()) {
        WorkingSetEntry fact =
            WorkingSetEntry.builder()
                .kind("code_artifact")
                .objectId(artifact.artifactId())
                .title(artifact.title())
                .revision((long) artifact.version())
                .taskId(task.id())
                .goalRevision(task.goalRevision())
                .touchedAt(task.updatedAt())
                .build();
        entries.add(fact);
      }
    }
  }

  private ConversationContextSnapshot bound(List<WorkingSetEntry> entries) {
    int omitted = 0;
    List<WorkingSetEntry> selected = new ArrayList<>();
    for (int i = entries.size() - 1; i >= 0; i--) {
      WorkingSetEntry entry = entries.get(i);
      List<WorkingSetEntry> candidate = new ArrayList<>(selected);
      candidate.addFirst(entry);
      if (selected.size() < 16
          && JsonUtils.toJson(
                      new ConversationContextSnapshot(candidate, entries.size(), "对象数量或字节上限"))
                  .getBytes(StandardCharsets.UTF_8)
                  .length
              <= 8192) {
        selected = candidate;
      } else {
        omitted++;
      }
    }
    return new ConversationContextSnapshot(selected, omitted, omitted == 0 ? null : "对象数量或字节上限");
  }
}
