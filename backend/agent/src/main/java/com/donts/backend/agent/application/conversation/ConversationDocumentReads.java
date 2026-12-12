package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import java.time.Instant;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 在授权读取成功后，以当前租约持久化可信文档事实并同步会话工作引用索引。 */
@Component
@RequiredArgsConstructor
public class ConversationDocumentReads {
  /** 持久化工作集文档阅读事实的存储。 */
  private final ConversationWorkingSetStore store;

  /** 会话级工作引用索引持久化入口。 */
  private final ConversationStore conversations;

  /** 当前任务的会话与租约围栏。 */
  private final TaskFence tasks;

  /** 在本账号的本次会话解析文档句柄。调用方仍须通过知识库重新校验文档可见性。 */
  public Optional<DocumentRef> resolve(RunLease lease, String handle) {
    return conversations
        .findReferenceByHandle(lease.ownerId(), lease.conversationId(), handle)
        .map(row -> row.summary().ref())
        .filter(DocumentRef.class::isInstance)
        .map(DocumentRef.class::cast);
  }

  /**
   * 在当前运行租约保护下记录本次授权读取到的正式知识文档及修订，刷新会话引用索引并返回其会话短句柄（若有）。
   *
   * @param lease 当前运行租约
   * @param document 文档标识
   * @param title 文档标题
   * @param revision 当前观察到的文档修订号
   * @return 分配的会话级短句柄（如 {@code d1}），不可用时返回 {@code null}
   */
  public String record(RunLease lease, String document, String title, long revision) {
    return tasks.fenced(
        lease,
        () -> {
          // 1. 写入会话文档阅读记录，供工作集冻结时直接检索。
          store.recordRead(lease, document, title, revision);
          // 2. 同步刷新 agent_conversation_references，保障长会话搜索与 open_reference 可定位。
          String resolvedTitle = title == null || title.isBlank() ? document : title.strip();
          DocumentRef docRef = new DocumentRef(document, revision);
          WorkRefSummary summary =
              WorkRefSummary.builder()
                  .ref(docRef)
                  .title(resolvedTitle)
                  .versionLabel(revision > 0 ? "r" + revision : null)
                  .sourceTaskId(lease.taskId())
                  .goalRevision(lease.goalRevision())
                  .touchedAt(Instant.now())
                  .build();
          conversations.upsertReference(lease.ownerId(), lease.conversationId(), summary);
          return conversations
              .findReferenceHandle(
                  lease.ownerId(), lease.conversationId(), docRef.refType(), docRef.objectKey())
              .orElse(null);
        });
  }
}
