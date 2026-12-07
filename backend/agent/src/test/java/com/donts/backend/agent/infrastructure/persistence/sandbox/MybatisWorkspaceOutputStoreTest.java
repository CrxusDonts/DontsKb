package com.donts.backend.agent.infrastructure.persistence.sandbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class MybatisWorkspaceOutputStoreTest {
  private static final Instant NOW = Instant.parse("2026-12-07T10:00:00Z");

  private static WorkspaceOutputView sample(int version, String assetId, String sha, String role) {
    return WorkspaceOutputView.builder()
        .id("out-1")
        .relativePath("outputs/chart.png")
        .workspacePath("outputs/chart.png")
        .fileName("chart.png")
        .role(role)
        .contentType("image/png")
        .size(128L)
        .sha256(sha)
        .assetId(assetId)
        .sourceKind("explicit")
        .version(version)
        .createdAt(NOW)
        .updatedAt(NOW)
        .build();
  }

  @Test
  void initialInsertRecordsVersionAndRegistersOutputReference() {
    WorkspaceOutputMapper mapper = mock(WorkspaceOutputMapper.class);
    ConversationReferenceRegistrar registrar = mock(ConversationReferenceRegistrar.class);
    MybatisWorkspaceOutputStore store = new MybatisWorkspaceOutputStore(mapper, registrar);

    WorkspaceOutputView v1 = sample(1, "asset-1", "a".repeat(64), "output");
    when(mapper.lockByPath("owner-1", "task-1", 1L, "outputs/chart.png")).thenReturn(null);
    when(mapper.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", v1)).thenReturn(v1);

    WorkspaceOutputView saved = store.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", v1);

    assertThat(saved).isEqualTo(v1);
    verify(mapper).insertVersion("owner-1", "sb-1", v1);
    verify(registrar).upsertOutputReference("owner-1", "conv-1", "task-1", 1L, v1);
  }

  @Test
  void consecutiveVersionAdvanceRecordsNewVersionAndRefreshesReference() {
    WorkspaceOutputMapper mapper = mock(WorkspaceOutputMapper.class);
    ConversationReferenceRegistrar registrar = mock(ConversationReferenceRegistrar.class);
    MybatisWorkspaceOutputStore store = new MybatisWorkspaceOutputStore(mapper, registrar);

    WorkspaceOutputView v1 = sample(1, "asset-1", "a".repeat(64), "output");
    WorkspaceOutputView v2 =
        sample(2, "asset-2", "b".repeat(64), "output").toBuilder()
            .updatedAt(NOW.plusSeconds(5))
            .build();
    when(mapper.lockByPath("owner-1", "task-1", 1L, "outputs/chart.png")).thenReturn(v1);
    when(mapper.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", v2)).thenReturn(v2);

    WorkspaceOutputView saved = store.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", v2);

    assertThat(saved).isEqualTo(v2);
    verify(mapper).insertVersion("owner-1", "sb-1", v2);
    verify(registrar).upsertOutputReference("owner-1", "conv-1", "task-1", 1L, v2);
  }

  @Test
  void sameVersionWithSameBytesPromotesMetadataWithoutInsertingDuplicateVersion() {
    WorkspaceOutputMapper mapper = mock(WorkspaceOutputMapper.class);
    ConversationReferenceRegistrar registrar = mock(ConversationReferenceRegistrar.class);
    MybatisWorkspaceOutputStore store = new MybatisWorkspaceOutputStore(mapper, registrar);

    WorkspaceOutputView existing = sample(1, "asset-1", "a".repeat(64), "source");
    WorkspaceOutputView promoted =
        sample(1, "asset-1", "a".repeat(64), "output").toBuilder()
            .updatedAt(NOW.plusSeconds(2))
            .build();
    when(mapper.lockByPath("owner-1", "task-1", 1L, "outputs/chart.png")).thenReturn(existing);
    when(mapper.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", promoted)).thenReturn(promoted);

    WorkspaceOutputView saved = store.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", promoted);

    assertThat(saved).isEqualTo(promoted);
    verify(mapper, never()).insertVersion(any(), any(), any());
    verify(registrar).upsertOutputReference("owner-1", "conv-1", "task-1", 1L, promoted);
  }

  @Test
  void rejectsSameVersionContentMutationAndNonConsecutiveVersionJumps() {
    WorkspaceOutputMapper mapper = mock(WorkspaceOutputMapper.class);
    ConversationReferenceRegistrar registrar = mock(ConversationReferenceRegistrar.class);
    MybatisWorkspaceOutputStore store = new MybatisWorkspaceOutputStore(mapper, registrar);

    WorkspaceOutputView existing = sample(2, "asset-2", "b".repeat(64), "output");
    when(mapper.lockByPath("owner-1", "task-1", 1L, "outputs/chart.png")).thenReturn(existing);

    WorkspaceOutputView mutatedSameVersion = sample(2, "asset-1", "a".repeat(64), "output");
    assertThatThrownBy(
            () -> store.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", mutatedSameVersion))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));

    WorkspaceOutputView skippedVersion = sample(4, "asset-4", "d".repeat(64), "output");
    assertThatThrownBy(
            () -> store.upsert("owner-1", "conv-1", "task-1", 1L, "sb-1", skippedVersion))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));

    verify(mapper, never()).upsert(any(), any(), any(), anyLong(), any(), any());
    verify(mapper, never()).insertVersion(any(), any(), any());
    verify(registrar, never()).upsertOutputReference(any(), any(), any(), anyLong(), any());
  }
}
