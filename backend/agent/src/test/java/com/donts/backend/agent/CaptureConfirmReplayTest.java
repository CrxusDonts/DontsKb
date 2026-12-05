package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.ProposalDecisions;
import com.donts.backend.agent.application.approval.dto.CaptureNoteContent;
import com.donts.backend.agent.application.capture.port.CaptureGrantStore;
import com.donts.backend.agent.application.content.artifact.port.DocumentArtifactStore;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.MybatisApprovalStore;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class CaptureConfirmReplayTest {
  @Test
  @SuppressWarnings("unchecked")
  void sameDecisionReplaysExpiredCaptureBeforeWaitingStateValidation() {
    var mapper = mock(ApprovalMapper.class);
    var taskMapper = mock(TaskMapper.class);
    var conversations = mock(ConversationMapper.class);
    var identity = mock(ExecutionIdentity.class);
    var captures = mock(CaptureAgentApi.class);
    String body =
        MybatisApprovalStore.encodeBody(
            new CaptureNoteContent(new CaptureAgentApi.Note("标题", "收集正文")));
    String digest = ContentDigests.sha256(body);
    var row = new ProposalRow();
    row.setId("proposal");
    row.setTaskId("task");
    row.setOwnerId("owner");
    row.setKind("capture_note");
    row.setBody(body);
    row.setDigest(digest);
    row.setStatus("pending");
    row.setGoalRevision(1);
    row.setExpiresAt(Instant.now().minusSeconds(1));
    var task = new TaskRow();
    task.setId("task");
    task.setConversationId("conversation");
    task.setOwnerId("owner");
    task.setSessionDigest("session");
    task.setGoalRevision(1);
    task.setStatus("waiting_confirmation");
    var recorded = new AtomicBoolean();
    when(mapper.get("owner", "proposal")).thenReturn(row);
    when(mapper.operation("owner", "operation")).thenAnswer(i -> recorded.get() ? row : null);
    when(mapper.fingerprint("owner", "operation")).thenReturn("confirm:" + digest);
    doAnswer(
            i -> {
              recorded.set(true);
              return null;
            })
        .when(mapper)
        .record("owner", "operation", "proposal", "confirm", digest);
    doAnswer(
            i -> {
              row.setStatus("expired");
              return null;
            })
        .when(mapper)
        .resolve("proposal", "expired", null);
    when(taskMapper.task("owner", "task")).thenReturn(task);
    when(conversations.lockConversation("owner", "conversation")).thenReturn("conversation");
    doAnswer(
            i -> {
              task.setStatus("blocked");
              return null;
            })
        .when(taskMapper)
        .forceTaskStatus("task", "blocked", null, "proposal_expired");
    when(identity.isActive(any())).thenReturn(true);
    var store =
        new MybatisApprovalStore(
            mapper,
            taskMapper,
            conversations,
            new ConversationEvents(
                conversations,
                taskMapper,
                new com.donts.backend.agent.infrastructure.events.EventSignal(),
                null,
                null),
            mock(TaskFence.class),
            mock(ObjectProvider.class),
            null);
    var decisions =
        new ProposalDecisions(
            store,
            mock(ExternalActionStore.class),
            mock(KnowledgeApi.class),
            mock(KnowledgeEditApi.class),
            captures,
            mock(CaptureGrantStore.class),
            mock(DocumentArtifactStore.class),
            identity,
            mock(TaskFence.class));
    var session = new SessionReference("owner", "session");
    var first = decisions.confirm(session, "proposal", "operation", digest);
    assertThat(first.status()).isEqualTo("expired");
    var replay =
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(
            () -> decisions.confirm(session, "proposal", "operation", digest));
    assertThat(replay).isEqualTo(first);
    assertThat(recorded).isTrue();
    assertThatThrownBy(() -> decisions.confirm(session, "proposal", "operation", "changed-digest"))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(captures);
    verify(mapper, times(1)).record("owner", "operation", "proposal", "confirm", digest);
  }
}
