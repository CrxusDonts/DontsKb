package com.donts.backend.agent.infrastructure.persistence.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskStreamMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class ConversationTitlePersistenceTest {
  private static final String OWNER = "owner-1";
  private static final String CONVERSATION = "conv-1";
  private static final String TASK = "task-1";

  @Test
  void manualRenameEmitsTitleChangedEventWhenTitleChanges() {
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisConversationStore store =
        new MybatisConversationStore(
            conversations,
            mock(TaskMapper.class),
            mock(TaskStreamMapper.class),
            events,
            null,
            null,
            null,
            null);

    Instant now = Instant.parse("2026-12-07T00:00:00Z");
    when(conversations.lockConversationTitle(OWNER, CONVERSATION)).thenReturn("新对话");
    when(conversations.renameConversation(OWNER, CONVERSATION, "重构鉴权流程")).thenReturn(1);
    when(conversations.conversation(OWNER, CONVERSATION))
        .thenReturn(
            ConversationRow.builder()
                .id(CONVERSATION)
                .title("重构鉴权流程")
                .sequence(1L)
                .createdAt(now)
                .updatedAt(now)
                .attentionJson("[]")
                .build());

    ConversationView view = store.renameConversation(OWNER, CONVERSATION, "重构鉴权流程");

    assertThat(view.title()).isEqualTo("重构鉴权流程");
    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.captor();
    verify(events)
        .appendConversationEvent(
            eq(CONVERSATION), eq(ConversationEventKind.TITLE_CHANGED), payloadCaptor.capture());
    assertThat(payloadCaptor.getValue().title()).isEqualTo("重构鉴权流程");
  }

  @Test
  void manualRenameWithIdenticalTitleRemainsIdempotentWithoutDuplicateEvent() {
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisConversationStore store =
        new MybatisConversationStore(
            conversations,
            mock(TaskMapper.class),
            mock(TaskStreamMapper.class),
            events,
            null,
            null,
            null,
            null);

    Instant now = Instant.parse("2026-12-07T00:00:00Z");
    when(conversations.lockConversationTitle(OWNER, CONVERSATION)).thenReturn("新对话");
    when(conversations.renameConversation(OWNER, CONVERSATION, "新对话")).thenReturn(1);
    when(conversations.conversation(OWNER, CONVERSATION))
        .thenReturn(
            ConversationRow.builder()
                .id(CONVERSATION)
                .title("新对话")
                .sequence(0L)
                .createdAt(now)
                .updatedAt(now)
                .attentionJson("[]")
                .build());

    ConversationView view = store.renameConversation(OWNER, CONVERSATION, "新对话");

    assertThat(view.title()).isEqualTo("新对话");
    verify(conversations).renameConversation(OWNER, CONVERSATION, "新对话");
    verify(events, never()).appendConversationEvent(any(), any(), any());
  }

  @Test
  void manualRenameThrowsNotFoundWhenOwnerOrConversationDoesNotMatch() {
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisConversationStore store =
        new MybatisConversationStore(
            conversations,
            mock(TaskMapper.class),
            mock(TaskStreamMapper.class),
            events,
            null,
            null,
            null,
            null);

    when(conversations.lockConversationTitle(OWNER, CONVERSATION)).thenReturn(null);

    assertThatThrownBy(() -> store.renameConversation(OWNER, CONVERSATION, "新标题"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verify(events, never()).appendConversationEvent(any(), any(), any());
  }

  @Test
  void appendMessageUsesCleanedPlaceholderTitle() {
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisConversationStore store =
        new MybatisConversationStore(
            conversations,
            mock(TaskMapper.class),
            mock(TaskStreamMapper.class),
            events,
            null,
            null,
            null,
            null);

    when(conversations.lockConversation(OWNER, CONVERSATION)).thenReturn(CONVERSATION);
    when(conversations.findMessageById(eq(OWNER), eq(CONVERSATION), any()))
        .thenReturn(
            ConversationMessageRow.builder()
                .id("msg-1")
                .conversationId(CONVERSATION)
                .ownerId(OWNER)
                .role("user")
                .kind("user_input")
                .content("### **排查** `Redis` 连接")
                .referencesJson("[]")
                .sentReferencesJson("[]")
                .createdAt(Instant.parse("2026-12-07T00:00:00Z"))
                .build());

    ConversationMessageCommand command =
        ConversationMessageCommand.builder()
            .id("msg-1")
            .ownerId(OWNER)
            .conversationId(CONVERSATION)
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .content("### **排查** `Redis` 连接")
            .build();
    store.appendMessage(command);

    verify(conversations).updateTitle(CONVERSATION, "排查 Redis 连接");
  }

  @Test
  void applyAutoTitleLocksUpdatesAndEmitsTitleChangedEventAtomically() {
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisConversationAutoTitleStore store =
        new MybatisConversationAutoTitleStore(conversations, events);

    when(conversations.lockConversation(OWNER, CONVERSATION)).thenReturn(CONVERSATION);
    when(conversations.updateAutoTitle(OWNER, CONVERSATION, TASK, "异步生成标题")).thenReturn(1);

    boolean applied = store.applyAutoTitle(OWNER, CONVERSATION, TASK, "异步生成标题");

    assertThat(applied).isTrue();
    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.captor();
    verify(events)
        .appendConversationEvent(
            eq(CONVERSATION), eq(ConversationEventKind.TITLE_CHANGED), payloadCaptor.capture());
    assertThat(payloadCaptor.getValue().title()).isEqualTo("异步生成标题");
  }

  @Test
  void applyAutoTitleSkipsEventWhenGuardedUpdateAffectsZeroRows() {
    ConversationMapper conversations = mock(ConversationMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisConversationAutoTitleStore store =
        new MybatisConversationAutoTitleStore(conversations, events);

    when(conversations.lockConversation(OWNER, CONVERSATION)).thenReturn(CONVERSATION);
    when(conversations.updateAutoTitle(OWNER, CONVERSATION, TASK, "异步生成标题")).thenReturn(0);

    assertThat(store.applyAutoTitle(OWNER, CONVERSATION, TASK, "异步生成标题")).isFalse();
    verify(events, never()).appendConversationEvent(any(), any(), any());
  }
}
