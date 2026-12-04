package com.donts.backend.agent.infrastructure.persistence.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.material.dto.ExecutionResultContent;
import com.donts.backend.agent.application.material.port.ExecutionResultReader;
import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskDetailView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedRunCancellation;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class MybatisDelegatedTaskStoreTest {
  private static final String OWNER = "00000000-0000-4000-8000-000000000001";
  private static final String TASK = "00000000-0000-4000-8000-000000000002";
  private static final String CONV = "00000000-0000-4000-8000-000000000003";
  private static final String CHILD = "00000000-0000-4000-8000-000000000004";
  private static final String REF = "00000000-0000-4000-8000-000000000005";
  private static final String MAT = "00000000-0000-4000-8000-000000000006";
  private static final Instant NOW = Instant.parse("2026-12-04T10:00:00Z");

  @SuppressWarnings("unchecked")
  @Test
  void detailLoadsFullOutputFromExecutionResultReaderAndReturnsIncrementalStepsAndMaterials() {
    var mapper = mock(DelegatedTaskMapper.class);
    var reader = mock(ExecutionResultReader.class);
    var readerProvider = (ObjectProvider<ExecutionResultReader>) mock(ObjectProvider.class);
    when(readerProvider.getIfAvailable()).thenReturn(reader);
    var store =
        new MybatisDelegatedTaskStore(
            mapper,
            mock(ConversationMapper.class),
            mock(TaskStreamMapper.class),
            mock(TaskMapper.class),
            mock(ConversationEvents.class),
            readerProvider,
            null,
            Clock.fixed(NOW, ZoneOffset.UTC));

    var row =
        DelegatedTaskRow.builder()
            .id(CHILD)
            .parentTaskId(TASK)
            .ownerId(OWNER)
            .goalRevision(2L)
            .runId("run-1")
            .fingerprint("a".repeat(64))
            .goal("对比两份方案")
            .role("协议对照")
            .contextText("背景内容")
            .status("succeeded")
            .summary("前 4000 字摘要")
            .iterationCount(3)
            .maxIterations(12)
            .toolCallCount(2)
            .traceVersion(6)
            .truncated(true)
            .fullResultRef(REF)
            .fullResultChars(9500)
            .startedAt(NOW.minusSeconds(12))
            .finishedAt(NOW)
            .durationMs(12000L)
            .build();
    when(mapper.findOwned(OWNER, TASK, CHILD)).thenReturn(row);
    when(mapper.stepsAfter(OWNER, TASK, CHILD, 1))
        .thenReturn(
            List.of(
                DelegatedTaskStepRow.builder()
                    .id("00000000-0000-4000-8000-000000000010")
                    .stepNo(2)
                    .kind("tool_call")
                    .status("completed")
                    .title("读取知识材料")
                    .materialId(MAT)
                    .durationMs(120L)
                    .startedAt(NOW.minusSeconds(10))
                    .finishedAt(NOW.minusSeconds(9))
                    .build()));
    when(mapper.materials(OWNER, TASK, CHILD))
        .thenReturn(
            List.of(
                DelegatedTaskMaterialRow.builder()
                    .id(MAT)
                    .title("架构设计")
                    .documentId("00000000-0000-4000-8000-000000000011")
                    .revision(4L)
                    .characters(2300)
                    .build()));
    when(reader.readOwnedPrefix(OWNER, TASK, 2L, REF, 64 * 1024))
        .thenReturn(Optional.of(new ExecutionResultContent("完整无截断正文内容", false)));

    DelegatedTaskDetailView detail = store.detail(OWNER, TASK, CHILD, 1);

    assertThat(detail.context()).isEqualTo("背景内容");
    assertThat(detail.fullOutput()).isEqualTo("完整无截断正文内容");
    assertThat(detail.outputTruncated()).isFalse();
    assertThat(detail.fullResultRef()).isEqualTo(REF);
    assertThat(detail.steps()).hasSize(1);
    assertThat(detail.steps().getFirst().stepNo()).isEqualTo(2);
    assertThat(detail.materials()).hasSize(1);
    assertThat(detail.materials().getFirst().title()).isEqualTo("架构设计");
  }

  @SuppressWarnings("unchecked")
  @Test
  void cancelMarksRunningChildCancelledAppendsStepNotifiesRegistryAndIsIdempotentOnTerminal() {
    var mapper = mock(DelegatedTaskMapper.class);
    var conversations = mock(ConversationMapper.class);
    var tasks = mock(TaskMapper.class);
    var events = mock(ConversationEvents.class);
    var cancellation = mock(DelegatedRunCancellation.class);
    var cancelProvider = (ObjectProvider<DelegatedRunCancellation>) mock(ObjectProvider.class);
    when(cancelProvider.getIfAvailable()).thenReturn(cancellation);
    var store =
        new MybatisDelegatedTaskStore(
            mapper,
            conversations,
            mock(TaskStreamMapper.class),
            tasks,
            events,
            null,
            cancelProvider,
            Clock.fixed(NOW, ZoneOffset.UTC));

    TaskRow parent = new TaskRow();
    parent.setId(TASK);
    parent.setConversationId(CONV);
    parent.setOwnerId(OWNER);
    when(tasks.task(OWNER, TASK)).thenReturn(parent);
    when(conversations.lockConversation(OWNER, CONV)).thenReturn(CONV);

    var running =
        DelegatedTaskRow.builder()
            .id(CHILD)
            .parentTaskId(TASK)
            .ownerId(OWNER)
            .goalRevision(1L)
            .runId("run-1")
            .fingerprint("a".repeat(64))
            .goal("长耗时调研")
            .status("running")
            .maxIterations(12)
            .startedAt(NOW.minusSeconds(5))
            .build();
    var cancelled =
        DelegatedTaskRow.builder()
            .id(CHILD)
            .parentTaskId(TASK)
            .ownerId(OWNER)
            .goalRevision(1L)
            .runId("run-1")
            .fingerprint("a".repeat(64))
            .goal("长耗时调研")
            .status("cancelled")
            .summary("已由用户手动停止该子任务。")
            .errorCode(DelegatedErrorCode.CANCELLED_BY_USER.getCode())
            .errorMessage("已由用户手动停止该子任务。")
            .maxIterations(12)
            .traceVersion(2)
            .startedAt(NOW.minusSeconds(5))
            .finishedAt(NOW)
            .durationMs(5000L)
            .build();
    when(mapper.findOwned(OWNER, TASK, CHILD)).thenReturn(running, cancelled, cancelled);
    when(mapper.cancelOwned(
            eq(OWNER),
            eq(TASK),
            eq(CHILD),
            eq(DelegatedErrorCode.CANCELLED_BY_USER.getCode()),
            eq("已由用户手动停止该子任务。"),
            eq(NOW),
            eq(5000)))
        .thenReturn(1);
    when(mapper.nextStepNo(CHILD)).thenReturn(3);

    DelegatedTaskView first = store.cancel(OWNER, TASK, CHILD);
    assertThat(first.status()).isEqualTo("cancelled");
    assertThat(first.errorCode()).isEqualTo(DelegatedErrorCode.CANCELLED_BY_USER.getCode());
    verify(mapper).insertStep(eq(CHILD), eq(TASK), eq(OWNER), any());
    verify(events).appendTask(OWNER, TASK, ConversationEventKind.TASK);
    verify(cancellation).cancel(CHILD);

    // 二次取消终态子任务直接幂等返回，不重复写步骤或推事件。
    DelegatedTaskView second = store.cancel(OWNER, TASK, CHILD);
    assertThat(second).isEqualTo(first);
    verify(mapper, never()).cancelOwned(eq(OWNER), eq(TASK), eq(CHILD), any(), any(), any(), eq(0));
  }

  @Test
  void startEnforcesNinePerGoalRevisionAndAllowsRetryAfterFailure() {
    var mapper = mock(DelegatedTaskMapper.class);
    var conversations = mock(ConversationMapper.class);
    var leases = mock(TaskStreamMapper.class);
    var events = mock(ConversationEvents.class);
    var store =
        new MybatisDelegatedTaskStore(
            mapper,
            conversations,
            leases,
            mock(TaskMapper.class),
            events,
            null,
            null,
            Clock.fixed(NOW, ZoneOffset.UTC));
    RunLease lease =
        RunLease.builder()
            .ownerId(OWNER)
            .taskId(TASK)
            .conversationId(CONV)
            .runId("run-1")
            .goalRevision(1L)
            .build();
    when(conversations.lockConversation(OWNER, CONV)).thenReturn(CONV);
    when(leases.streamFence(lease)).thenReturn(new StreamFenceRow(TASK, CONV, 0));

    DelegatedAssignment assignment = new DelegatedAssignment("重派目标", "上下文", "调研");
    String fp =
        com.donts.backend.agent.domain.task.service.ContentDigests.sha256(
            JsonUtils.toJson(assignment));
    DelegatedTaskRow priorFailed =
        DelegatedTaskRow.builder()
            .id(CHILD)
            .parentTaskId(TASK)
            .ownerId(OWNER)
            .goalRevision(1L)
            .runId("run-1")
            .fingerprint(fp)
            .goal("重派目标")
            .role("调研")
            .status("failed")
            .maxIterations(12)
            .build();
    when(mapper.current(lease)).thenReturn(List.of(priorFailed));
    when(mapper.call(lease, "retry-call")).thenReturn(null);
    when(mapper.countInGoalRevision(lease)).thenReturn(8);

    var retried = store.start(lease, "retry-call", List.of(assignment));
    assertThat(retried.started()).isTrue();
    assertThat(retried.tasks()).hasSize(1);
    assertThat(retried.tasks().getFirst().status()).isEqualTo("running");
    assertThat(retried.tasks().getFirst().id()).isNotEqualTo(CHILD);
    verify(mapper).insert(eq(lease), eq(9), any());

    // 第 10 项超出单目标修订 9 项配额，必须拒绝。
    when(mapper.countInGoalRevision(lease)).thenReturn(9);
    assertThatThrownBy(() -> store.start(lease, "overflow", List.of(assignment)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE);
    verify(mapper, never()).insert(eq(lease), eq(10), any());
    verify(mapper, never()).insert(eq(lease), anyInt(), eq(null));
  }
}
