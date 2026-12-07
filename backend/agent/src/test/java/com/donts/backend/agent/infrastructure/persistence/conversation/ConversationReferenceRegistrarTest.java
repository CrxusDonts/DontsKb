package com.donts.backend.agent.infrastructure.persistence.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class ConversationReferenceRegistrarTest {
  @Test
  void mapsAllWorkRefTypesToExpectedSingleLetterHandlePrefixes() {
    assertThat(ConversationReferenceRegistrar.prefixForType("material")).isEqualTo("m");
    assertThat(ConversationReferenceRegistrar.prefixForType("document")).isEqualTo("d");
    assertThat(ConversationReferenceRegistrar.prefixForType("capture")).isEqualTo("c");
    assertThat(ConversationReferenceRegistrar.prefixForType("output")).isEqualTo("o");
    assertThat(ConversationReferenceRegistrar.prefixForType("proposal")).isEqualTo("p");
    assertThat(ConversationReferenceRegistrar.prefixForType("task")).isEqualTo("t");
    assertThat(ConversationReferenceRegistrar.prefixForType("unknown")).isEqualTo("r");
    assertThat(ConversationReferenceRegistrar.prefixForType(null)).isEqualTo("r");
  }

  @Test
  void upsertReferenceLocksScopeAssignsMonotonicHandleAndPreservesExistingHandleOnUpdate() {
    ConversationMapper mapper = mock(ConversationMapper.class);
    ConversationReferenceRegistrar registrar = new ConversationReferenceRegistrar(mapper);

    // 1. 首次写入文档引用时获取咨询锁并按当前最大序号递增分配 d3。
    when(mapper.findReferenceHandle("owner-1", "conv-1", "document", "doc-1:r1")).thenReturn(null);
    when(mapper.maxReferenceHandleNumber("owner-1", "conv-1", "document", "^d[0-9]+$"))
        .thenReturn(2);
    ConversationReferenceRow first =
        ConversationReferenceRow.builder()
            .id("ref-1")
            .ownerId("owner-1")
            .conversationId("conv-1")
            .refType("document")
            .objectKey("doc-1:r1")
            .goalRevision(1L)
            .title("设计方案")
            .refJson("{\"refType\":\"document\",\"documentId\":\"doc-1\",\"revision\":1}")
            .build();
    registrar.upsertReference(first);

    verify(mapper).lockReferenceHandleScope("owner-1", "conv-1", "document");
    ArgumentCaptor<ConversationReferenceRow> firstCaptor =
        ArgumentCaptor.forClass(ConversationReferenceRow.class);
    verify(mapper).upsertReference(firstCaptor.capture());
    assertThat(firstCaptor.getValue().shortHandle()).isEqualTo("d3");

    // 2. 更新已存在对象键时复用原句柄 d3，不再递增序号。
    ConversationMapper updateMapper = mock(ConversationMapper.class);
    ConversationReferenceRegistrar updateRegistrar =
        new ConversationReferenceRegistrar(updateMapper);
    when(updateMapper.findReferenceHandle("owner-1", "conv-1", "document", "doc-1:r1"))
        .thenReturn("d3");
    updateRegistrar.upsertReference(first);

    verify(updateMapper).lockReferenceHandleScope("owner-1", "conv-1", "document");
    verify(updateMapper, never())
        .maxReferenceHandleNumber(anyString(), anyString(), anyString(), anyString());
    ArgumentCaptor<ConversationReferenceRow> updateCaptor =
        ArgumentCaptor.forClass(ConversationReferenceRow.class);
    verify(updateMapper).upsertReference(updateCaptor.capture());
    assertThat(updateCaptor.getValue().shortHandle()).isEqualTo("d3");
  }

  @Test
  void registerMaterialReferenceAssignsMaterialHandleTruncatesTitleAndIsIdempotent() {
    ConversationMapper mapper = mock(ConversationMapper.class);
    ConversationReferenceRegistrar registrar = new ConversationReferenceRegistrar(mapper);
    String sha = "a".repeat(64);
    String longTitle = "标".repeat(320);
    MaterialView metadata =
        MaterialView.builder()
            .id("mat-1")
            .title(longTitle)
            .revision(3L)
            .sha256(sha)
            .characters(100)
            .readCharacters(0)
            .byteSize(200)
            .build();

    when(mapper.findReferenceHandle("owner-1", "conv-1", "material", "task-1:mat-1"))
        .thenReturn(null);
    when(mapper.maxReferenceHandleNumber("owner-1", "conv-1", "material", "^m[0-9]+$"))
        .thenReturn(0);

    registrar.registerMaterialReference("owner-1", "conv-1", "task-1", metadata, null);

    verify(mapper).lockReferenceHandleScope("owner-1", "conv-1", "material");
    ArgumentCaptor<ConversationReferenceRow> captor =
        ArgumentCaptor.forClass(ConversationReferenceRow.class);
    verify(mapper).insertReferenceIfAbsent(captor.capture());
    ConversationReferenceRow saved = captor.getValue();
    assertThat(saved.shortHandle()).isEqualTo("m1");
    assertThat(saved.objectKey()).isEqualTo("task-1:mat-1");
    assertThat(saved.goalRevision()).isZero();
    assertThat(saved.versionLabel()).isEqualTo("r3");
    assertThat(saved.title()).hasSize(300);
    assertThat(JsonUtils.fromJson(saved.refJson(), MaterialRef.class))
        .isEqualTo(new MaterialRef("task-1", "mat-1", sha));

    // 已登记同对象键时保持幂等跳过写入。
    ConversationMapper existingMapper = mock(ConversationMapper.class);
    ConversationReferenceRegistrar existingRegistrar =
        new ConversationReferenceRegistrar(existingMapper);
    when(existingMapper.findReferenceHandle("owner-1", "conv-1", "material", "task-1:mat-1"))
        .thenReturn("m1");
    existingRegistrar.registerMaterialReference("owner-1", "conv-1", "task-1", metadata, null);
    verify(existingMapper, never()).insertReferenceIfAbsent(any());
  }

  @Test
  void upsertOutputReferenceAssignsOutputHandleAndEncodesOutputRefPayload() {
    ConversationMapper mapper = mock(ConversationMapper.class);
    ConversationReferenceRegistrar registrar = new ConversationReferenceRegistrar(mapper);
    Instant updatedAt = Instant.parse("2026-12-07T12:00:00Z");
    String sha = "b".repeat(64);
    WorkspaceOutputView output =
        WorkspaceOutputView.builder()
            .id("out-1")
            .relativePath("outputs/report.pdf")
            .workspacePath("outputs/report.pdf")
            .fileName("report.pdf")
            .role("output")
            .contentType("application/pdf")
            .size(1024L)
            .sha256(sha)
            .assetId("asset-1")
            .sourceKind("explicit")
            .version(2)
            .createdAt(updatedAt.minusSeconds(60))
            .updatedAt(updatedAt)
            .build();

    when(mapper.findReferenceHandle("owner-1", "conv-1", "output", "out-1:v2")).thenReturn(null);
    when(mapper.maxReferenceHandleNumber("owner-1", "conv-1", "output", "^o[0-9]+$")).thenReturn(4);

    registrar.upsertOutputReference("owner-1", "conv-1", "task-1", 3L, output);

    verify(mapper).lockReferenceHandleScope("owner-1", "conv-1", "output");
    ArgumentCaptor<ConversationReferenceRow> captor =
        ArgumentCaptor.forClass(ConversationReferenceRow.class);
    verify(mapper).upsertOutputReference(captor.capture());
    ConversationReferenceRow saved = captor.getValue();
    assertThat(saved.shortHandle()).isEqualTo("o5");
    assertThat(saved.objectKey()).isEqualTo("out-1:v2");
    assertThat(saved.goalRevision()).isEqualTo(3L);
    assertThat(saved.versionLabel()).isEqualTo("v2");
    assertThat(saved.title()).isEqualTo("report.pdf");
    assertThat(saved.status()).isEqualTo("output");
    assertThat(saved.touchedAt()).isEqualTo(updatedAt);
    assertThat(JsonUtils.fromJson(saved.refJson(), OutputRef.class))
        .isEqualTo(new OutputRef("task-1", "out-1", 2, sha, "outputs/report.pdf"));
  }
}
