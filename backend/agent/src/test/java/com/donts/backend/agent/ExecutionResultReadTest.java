package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class ExecutionResultReadTest {
  @Test
  void utf8PagesReassembleExactlyAndRejectOffsetsInsideCodePoints() throws Exception {
    byte[] original = "甲乙🙂abc".getBytes(StandardCharsets.UTF_8);
    var type = Class.forName("com.donts.backend.agent.application.material.ExecutionResults");
    var page = type.getMethod("utf8Page", byte[].class, int.class, int.class);
    var first = page.invoke(null, original, 0, 7);
    String firstText = (String) first.getClass().getMethod("content").invoke(first);
    int next = (int) first.getClass().getMethod("nextOffset").invoke(first);
    assertThat(firstText).isEqualTo("甲乙");
    assertThat(next).isEqualTo(6);
    var second = page.invoke(null, original, next, 7);
    String secondText = (String) second.getClass().getMethod("content").invoke(second);
    assertThat((firstText + secondText).getBytes(StandardCharsets.UTF_8)).isEqualTo(original);
    assertThatThrownBy(() -> page.invoke(null, original, 1, 7))
        .hasCauseInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void storedResultReadsExactImmutableBytesAndRejectsDifferentOwnerGoalAndExpiry() {
    var store = new MemoryResultStore();
    @SuppressWarnings("unchecked")
    var assets =
        (org.springframework.beans.factory.ObjectProvider<
                com.donts.backend.asset.api.AssetMaintenanceApi>)
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    var instant = java.time.Instant.parse("2026-11-15T00:00:00Z");
    var clock = java.time.Clock.fixed(instant, java.time.ZoneOffset.UTC);
    var service =
        new com.donts.backend.agent.application.material.ExecutionResults(store, assets, clock);
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .conversationId("conversation")
            .runId("run")
            .goalRevision(3)
            .build();
    String original = "甲🙂\n".repeat(3000);
    String ref = service.store(lease, "call-1", original);
    assertThat(service.store(lease, "call-1", original)).isEqualTo(ref);
    var first = service.read(lease, ref, 0, 16384);
    var next = service.read(lease, ref, first.nextOffset(), 16384);
    assertThat((first.content() + next.content()).getBytes(StandardCharsets.UTF_8))
        .isEqualTo(original.getBytes(StandardCharsets.UTF_8));
    assertThat(next.complete()).isTrue();
    assertThatThrownBy(() -> service.store(lease, "call-1", original + "changed"))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> service.read(lease.toBuilder().ownerId("other").build(), ref, 0, 100))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> service.read(lease.toBuilder().goalRevision(4).build(), ref, 0, 100))
        .isInstanceOf(RuntimeException.class);
    var expired =
        new com.donts.backend.agent.application.material.ExecutionResults(
            store,
            assets,
            java.time.Clock.fixed(
                instant.plus(java.time.Duration.ofDays(8)), java.time.ZoneOffset.UTC));
    assertThatThrownBy(() -> expired.read(lease, ref, 0, 100)).isInstanceOf(RuntimeException.class);
  }

  @SuppressWarnings("unchecked")
  @Test
  void retryAfterUploadReusesReceiptAcrossRuns() throws Exception {
    var provider =
        (org.springframework.beans.factory.ObjectProvider<
                com.donts.backend.asset.api.AssetMaintenanceApi>)
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    var api = org.mockito.Mockito.mock(com.donts.backend.asset.api.AssetMaintenanceApi.class);
    org.mockito.Mockito.when(provider.getIfAvailable()).thenReturn(api);
    String original = "x".repeat(70000);
    String digest =
        java.util.HexFormat.of()
            .formatHex(
                java.security.MessageDigest.getInstance("SHA-256")
                    .digest(original.getBytes(StandardCharsets.UTF_8)));
    var receipt =
        new com.donts.backend.asset.api.TemporaryAssetView(
            "55555555-5555-5555-5555-555555555555",
            "stored",
            original.length(),
            digest,
            java.time.Instant.now().plusSeconds(3600));
    org.mockito.Mockito.when(
            api.recoverTemporary(
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString()))
        .thenReturn(java.util.Optional.empty(), java.util.Optional.of(receipt));
    org.mockito.Mockito.when(
            api.putTemporary(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any()))
        .thenReturn(receipt);
    var store =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.material.port.ExecutionResultStore.class);
    org.mockito.Mockito.when(
            store.byCall(
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.anyString()))
        .thenReturn(java.util.Optional.empty());
    org.mockito.Mockito.when(
            store.insert(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any()))
        .thenThrow(new IllegalStateException("lost lease after upload"))
        .thenAnswer(invocation -> invocation.getArgument(1));
    var service =
        new com.donts.backend.agent.application.material.ExecutionResults(
            store, provider, java.time.Clock.systemUTC());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .conversationId("22222222-2222-2222-2222-222222222222")
            .runId("33333333-3333-3333-3333-333333333333")
            .goalRevision(1)
            .build();
    assertThatThrownBy(() -> service.store(lease, "same-call", original))
        .isInstanceOf(IllegalStateException.class);
    var resumed = lease.toBuilder().runId("44444444-4444-4444-4444-444444444444").build();
    assertThat(service.store(resumed, "same-call", original)).isNotBlank();
    org.mockito.Mockito.verify(api, org.mockito.Mockito.times(1))
        .putTemporary(
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.any(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.any());
  }

  @SuppressWarnings("unchecked")
  @Test
  void largeResultReadsAtMostTwoVerifiedBlocksPerPageAndRejectsCorruption() throws Exception {
    var provider =
        (org.springframework.beans.factory.ObjectProvider<
                com.donts.backend.asset.api.AssetMaintenanceApi>)
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    var api = org.mockito.Mockito.mock(com.donts.backend.asset.api.AssetMaintenanceApi.class);
    org.mockito.Mockito.when(provider.getIfAvailable()).thenReturn(api);
    byte[] bytes = "x".repeat(70000).getBytes(StandardCharsets.UTF_8);
    String digest =
        java.util.HexFormat.of()
            .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
    var receipt =
        new com.donts.backend.asset.api.TemporaryAssetView(
            "55555555-5555-5555-5555-555555555555",
            "stored",
            bytes.length,
            digest,
            java.time.Instant.now().plusSeconds(3600));
    org.mockito.Mockito.when(
            api.recoverTemporary(
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString()))
        .thenReturn(java.util.Optional.empty());
    org.mockito.Mockito.when(
            api.putTemporary(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any()))
        .thenReturn(receipt);
    org.mockito.Mockito.when(
            api.readTemporaryRange(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.anyInt()))
        .thenAnswer(
            invocation ->
                java.util.Arrays.copyOfRange(
                    bytes,
                    Math.toIntExact(invocation.getArgument(2)),
                    Math.toIntExact((long) invocation.getArgument(2))
                        + (int) invocation.getArgument(3)));
    var service =
        new com.donts.backend.agent.application.material.ExecutionResults(
            new MemoryResultStore(), provider, java.time.Clock.systemUTC());
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .conversationId("22222222-2222-2222-2222-222222222222")
            .runId("33333333-3333-3333-3333-333333333333")
            .goalRevision(1)
            .build();
    String ref = service.store(lease, "call", new String(bytes, StandardCharsets.UTF_8));
    var page = service.read(lease, ref, 10, 16384);
    assertThat(page.content()).isEqualTo("x".repeat(16384));
    org.mockito.Mockito.verify(api, org.mockito.Mockito.times(2))
        .readTemporaryRange(
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyString(),
            org.mockito.ArgumentMatchers.anyLong(),
            org.mockito.ArgumentMatchers.anyInt());
    org.mockito.Mockito.verify(api, org.mockito.Mockito.never())
        .readTemporary(
            org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());
    bytes[100] = 'z';
    assertThatThrownBy(() -> service.read(lease, ref, 10, 100))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @SuppressWarnings("unchecked")
  @Test
  void legacyResultIsVerifiedOnceThenUsesBoundedRanges() throws Exception {
    var provider =
        (org.springframework.beans.factory.ObjectProvider<
                com.donts.backend.asset.api.AssetMaintenanceApi>)
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    var api = org.mockito.Mockito.mock(com.donts.backend.asset.api.AssetMaintenanceApi.class);
    org.mockito.Mockito.when(provider.getIfAvailable()).thenReturn(api);
    byte[] bytes = "x".repeat(70000).getBytes(StandardCharsets.UTF_8);
    String digest =
        java.util.HexFormat.of()
            .formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
    var store = new MemoryResultStore();
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .build();
    var value =
        com.donts.backend.agent.application.material.dto.StoredExecutionResult.builder()
            .ref("ref")
            .ownerId("owner")
            .taskId("task")
            .goalRevision(1)
            .callId("call")
            .sha256(digest)
            .byteLength(bytes.length)
            .temporaryId("temp")
            .expiresAt(java.time.Instant.now().plusSeconds(3600))
            .build();
    store.insert(lease, value);
    org.mockito.Mockito.when(api.readTemporary("owner", "temp"))
        .thenReturn(new com.donts.backend.asset.api.AssetApi.AssetDownload(null, bytes));
    org.mockito.Mockito.when(
            api.readTemporaryRange(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyLong(),
                org.mockito.ArgumentMatchers.anyInt()))
        .thenAnswer(
            invocation ->
                java.util.Arrays.copyOfRange(
                    bytes,
                    Math.toIntExact(invocation.getArgument(2)),
                    Math.toIntExact((long) invocation.getArgument(2))
                        + (int) invocation.getArgument(3)));
    var service =
        new com.donts.backend.agent.application.material.ExecutionResults(
            store, provider, java.time.Clock.systemUTC());
    assertThat(service.read(lease, "ref", 0, 100).content()).isEqualTo("x".repeat(100));
    assertThat(service.read(lease, "ref", 100, 100).content()).isEqualTo("x".repeat(100));
    org.mockito.Mockito.verify(api, org.mockito.Mockito.times(1)).readTemporary("owner", "temp");
    org.mockito.Mockito.verify(api, org.mockito.Mockito.times(1))
        .readTemporaryRange("owner", "temp", 0, 16384);
  }

  @SuppressWarnings("unchecked")
  @Test
  void conflictingUnfinishedUploadKeepsOriginalAvailableForProjection() {
    var provider =
        (org.springframework.beans.factory.ObjectProvider<
                com.donts.backend.asset.api.AssetMaintenanceApi>)
            org.mockito.Mockito.mock(org.springframework.beans.factory.ObjectProvider.class);
    var api = org.mockito.Mockito.mock(com.donts.backend.asset.api.AssetMaintenanceApi.class);
    org.mockito.Mockito.when(provider.getIfAvailable()).thenReturn(api);
    org.mockito.Mockito.when(
            api.recoverTemporary(
                org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString()))
        .thenReturn(java.util.Optional.empty());
    org.mockito.Mockito.when(
            api.putTemporary(
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.any()))
        .thenThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.OPERATION_CONFLICT));
    var lease =
        com.donts.backend.agent.application.task.dto.ExecutionLease.builder()
            .ownerId("owner")
            .taskId("11111111-1111-1111-1111-111111111111")
            .conversationId("22222222-2222-2222-2222-222222222222")
            .runId("33333333-3333-3333-3333-333333333333")
            .goalRevision(1)
            .build();
    var service =
        new com.donts.backend.agent.application.material.ExecutionResults(
            new MemoryResultStore(), provider, java.time.Clock.systemUTC());
    assertThatThrownBy(() -> service.store(lease, "call", "x".repeat(70000)))
        .isInstanceOfSatisfying(
            com.donts.backend.common.error.BusinessException.class,
            failure ->
                assertThat(failure.getCode())
                    .isEqualTo(com.donts.backend.common.error.ErrorCode.DEPENDENCY_UNAVAILABLE));
  }

  static final class MemoryResultStore
      implements com.donts.backend.agent.application.material.port.ExecutionResultStore {
    private final java.util.Map<
            String, com.donts.backend.agent.application.material.dto.StoredExecutionResult>
        values = new java.util.HashMap<>();

    public java.util.Optional<
            com.donts.backend.agent.application.material.dto.StoredExecutionResult>
        byCall(com.donts.backend.agent.application.task.dto.ExecutionLease lease, String callId) {
      return values.values().stream()
          .filter(
              value ->
                  value.callId().equals(callId)
                      && value.ownerId().equals(lease.ownerId())
                      && value.taskId().equals(lease.taskId())
                      && value.goalRevision() == lease.goalRevision())
          .findFirst();
    }

    public java.util.Optional<
            com.donts.backend.agent.application.material.dto.StoredExecutionResult>
        find(com.donts.backend.agent.application.task.dto.ExecutionLease lease, String ref) {
      return java.util.Optional.ofNullable(values.get(ref));
    }

    public com.donts.backend.agent.application.material.dto.StoredExecutionResult
        initializeChunkHashes(
            com.donts.backend.agent.application.task.dto.ExecutionLease lease,
            com.donts.backend.agent.application.material.dto.StoredExecutionResult value,
            String hashes) {
      var updated = value.toBuilder().chunkHashes(hashes).build();
      values.put(updated.ref(), updated);
      return updated;
    }

    public com.donts.backend.agent.application.material.dto.StoredExecutionResult insert(
        com.donts.backend.agent.application.task.dto.ExecutionLease lease,
        com.donts.backend.agent.application.material.dto.StoredExecutionResult value) {
      values.put(value.ref(), value);
      return value;
    }
  }
}
