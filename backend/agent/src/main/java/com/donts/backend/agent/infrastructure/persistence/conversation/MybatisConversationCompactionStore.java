package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 会话级手动上下文压缩的 1-to-1 MyBatis 持久化适配器。 */
@Repository
@RequiredArgsConstructor
public class MybatisConversationCompactionStore implements ConversationCompactionStore {
  /** 空 JSON 数组字面量，用于无引用的系统边界消息。 */
  private static final String EMPTY_JSON_ARRAY = "[]";

  /** 会话压缩记录专属 Mapper。 */
  private final ConversationCompactionMapper compactions;

  /** 会话与系统边界消息写入 Mapper。 */
  private final ConversationMapper conversations;

  /** 同事务会话增量事件追加器。 */
  private final ConversationEvents events;

  @Override
  public Optional<ConversationCompactionRecord> findByOperation(
      String ownerId, String conversationId, String operationId) {
    ConversationCompactionRow row =
        compactions.findByOperation(ownerId, conversationId, operationId);
    return Optional.ofNullable(row).map(ConversationCompactionRow::toRecord);
  }

  @Override
  public Optional<ConversationCompactionRecord> findLatest(String ownerId, String conversationId) {
    ConversationCompactionRow row = compactions.findLatest(ownerId, conversationId);
    return Optional.ofNullable(row).map(ConversationCompactionRow::toRecord);
  }

  @Override
  @Transactional
  public ConversationCompactionView saveWithMessage(SaveConversationCompactionCommand command) {
    // 1. 先写入可见 system/compaction_summary 会话消息（不覆盖会话标题，operation_id 置空避免与用户消息冲突）。
    ConversationMessageRow messageRow =
        ConversationMessageRow.builder()
            .id(command.messageId())
            .conversationId(command.conversationId())
            .ownerId(command.ownerId())
            .role(ConversationMessageRole.SYSTEM.getCode())
            .kind(ConversationMessageKind.COMPACTION_SUMMARY.getCode())
            .content(command.summaryText())
            .referencesJson(EMPTY_JSON_ARRAY)
            .sentReferencesJson(EMPTY_JSON_ARRAY)
            .build();
    conversations.insertMessage(messageRow);

    // 2. 同事务写入压缩锚点记录，满足 message_id 外键并供后续左联查询填充 compactionMeta。
    ConversationCompactionRow compactionRow =
        ConversationCompactionRow.builder()
            .id(command.id())
            .conversationId(command.conversationId())
            .ownerId(command.ownerId())
            .operationId(command.operationId())
            .requestHash(command.requestHash())
            .anchorTaskId(command.anchorTaskId())
            .anchorCreatedAt(command.anchorCreatedAt())
            .compactedTurns(command.compactedTurns())
            .sourceChars(command.sourceChars())
            .summaryChars(command.summaryChars())
            .instruction(command.instruction())
            .summaryText(command.summaryText())
            .messageId(command.messageId())
            .build();
    compactions.insert(compactionRow);

    // 3. 回读左联后的完整消息视图（含 compactionMeta），同事务追加 MESSAGE 事件并分配单调序号。
    ConversationMessageView savedMessage =
        conversations
            .findMessageById(command.ownerId(), command.conversationId(), command.messageId())
            .view();
    EventPayload payload =
        EventPayload.builder().message(savedMessage).contextUsage(command.contextUsage()).build();
    long sequence =
        events.appendWithSequence(
            null, command.conversationId(), ConversationEventKind.MESSAGE, payload);
    ConversationCompactionRecord saved =
        compactions.findById(command.ownerId(), command.conversationId(), command.id()).toRecord();
    return saved.view(sequence);
  }
}
