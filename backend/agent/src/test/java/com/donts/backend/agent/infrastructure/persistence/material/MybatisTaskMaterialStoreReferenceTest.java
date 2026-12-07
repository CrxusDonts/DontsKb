package com.donts.backend.agent.infrastructure.persistence.material;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class MybatisTaskMaterialStoreReferenceTest {
  @Test
  void saveMaterialExplicitlyRegistersMaterialReferenceInSameTransaction() {
    TaskMaterialMapper materials = mock(TaskMaterialMapper.class);
    TaskMapper tasks = mock(TaskMapper.class);
    TaskFence fence = mock(TaskFence.class);
    ConversationEvents events = mock(ConversationEvents.class);
    ConversationReferenceRegistrar registrar = mock(ConversationReferenceRegistrar.class);
    MybatisTaskMaterialStore store =
        new MybatisTaskMaterialStore(materials, tasks, fence, events, registrar, null, null);

    RunLease lease =
        RunLease.builder()
            .ownerId("owner-1")
            .conversationId("conv-1")
            .taskId("task-1")
            .runId("run-1")
            .fencing(1L)
            .goalRevision(1L)
            .build();
    String sha = "c".repeat(64);
    MaterialView metadata =
        MaterialView.builder()
            .id("mat-1")
            .externalSource("web:search")
            .title("外部检索资料")
            .revision(1L)
            .sha256(sha)
            .characters(12)
            .readCharacters(0)
            .byteSize(24)
            .build();
    MaterialContent input = new MaterialContent(metadata, "冻结正文", null);

    TaskRow taskRow = new TaskRow();
    taskRow.setId("task-1");
    taskRow.setOwnerId("owner-1");
    taskRow.setConversationId("conv-1");
    taskRow.setGoal("检索任务");
    taskRow.setGoalRevision(1L);
    taskRow.setStatus("running");
    taskRow.setMaterialsJson("[]");
    taskRow.setCreatedAt(Instant.parse("2026-12-07T00:00:00Z"));
    taskRow.setUpdatedAt(Instant.parse("2026-12-07T00:00:00Z"));
    MaterialRow persisted =
        MaterialRow.builder()
            .id("mat-1")
            .taskId("task-1")
            .ownerId("owner-1")
            .externalSource("web:search")
            .title("外部检索资料")
            .revision(1L)
            .sha256(sha)
            .characters(12)
            .readCharacters(0)
            .byteSize(24)
            .body("冻结正文")
            .build();

    when(materials.materialBySource("task-1", "external:mat-1")).thenReturn(null, persisted);
    when(tasks.task("owner-1", "task-1")).thenReturn(taskRow);

    MaterialContent saved = store.saveMaterial(lease, input);

    assertThat(saved.metadata().id()).isEqualTo("mat-1");
    verify(materials).insertMaterial("task-1", "owner-1", input, null);
    verify(registrar)
        .registerMaterialReference(
            eq("owner-1"), eq("conv-1"), eq("task-1"), eq(metadata), isNull());
  }

  @Test
  void saveMaterialSkipsInsertAndReferenceRegistrationWhenDuplicateAlreadyExists() {
    TaskMaterialMapper materials = mock(TaskMaterialMapper.class);
    TaskMapper tasks = mock(TaskMapper.class);
    TaskFence fence = mock(TaskFence.class);
    ConversationEvents events = mock(ConversationEvents.class);
    ConversationReferenceRegistrar registrar = mock(ConversationReferenceRegistrar.class);
    MybatisTaskMaterialStore store =
        new MybatisTaskMaterialStore(materials, tasks, fence, events, registrar, null, null);

    RunLease lease =
        RunLease.builder()
            .ownerId("owner-1")
            .conversationId("conv-1")
            .taskId("task-1")
            .runId("run-1")
            .fencing(1L)
            .goalRevision(1L)
            .build();
    String sha = "d".repeat(64);
    MaterialView metadata =
        MaterialView.builder()
            .id("mat-1")
            .documentId("doc-1")
            .title("已存在文档")
            .revision(1L)
            .sha256(sha)
            .characters(10)
            .readCharacters(0)
            .byteSize(20)
            .build();
    MaterialRow existing =
        MaterialRow.builder()
            .id("mat-1")
            .taskId("task-1")
            .ownerId("owner-1")
            .documentId("doc-1")
            .title("已存在文档")
            .revision(1L)
            .sha256(sha)
            .characters(10)
            .readCharacters(0)
            .byteSize(20)
            .body("原文")
            .build();
    when(materials.materialBySource("task-1", "doc-1")).thenReturn(existing);

    MaterialContent returned = store.saveMaterial(lease, new MaterialContent(metadata, "原文", null));

    assertThat(returned.metadata().id()).isEqualTo("mat-1");
    verify(materials, never()).insertMaterial(any(), any(), any(), any());
    verify(registrar, never()).registerMaterialReference(any(), any(), any(), any(), any());
  }
}
