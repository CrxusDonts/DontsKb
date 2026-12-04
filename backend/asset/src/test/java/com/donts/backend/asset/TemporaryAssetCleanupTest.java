package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.asset.application.TemporaryAssetCleanup;
import com.donts.backend.asset.application.TemporaryAssets;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.asset.infrastructure.persistence.ephemeral.EphemeralMapper;
import com.donts.backend.asset.infrastructure.persistence.ephemeral.MybatisEphemeralObjects;
import com.donts.backend.asset.infrastructure.persistence.uploadrequest.AssetUploadMapper;
import java.lang.reflect.Method;
import java.time.*;
import java.util.*;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

class TemporaryAssetCleanupTest {
  @Test
  void onlyExpiredOwnedLedgerObjectsAreDeletedAndAuditIsRetained() {
    var repo = mock(EphemeralObjects.class);
    var storage = mock(ObjectStorage.class);
    var requests = mock(AssetUploadRequests.class);
    var asset =
        Asset.preparePlaced(
            UUID.randomUUID().toString(),
            "execution.json",
            "application/json",
            new byte[] {1},
            Instant.EPOCH,
            new TaskFilePlacement(
                UUID.randomUUID().toString(),
                UUID.randomUUID().toString(),
                TaskFileArea.RUNS,
                UUID.randomUUID().toString(),
                "execution.json"));
    var row =
        EphemeralObject.builder()
            .asset(asset)
            .operationId(UUID.randomUUID().toString())
            .state(TemporaryAssetState.STORED)
            .expiresAt(Instant.EPOCH.plusSeconds(604800))
            .build();
    when(repo.expiredDue(any(), eq(32))).thenReturn(List.of(row));
    when(repo.find(asset.ownerId(), asset.id())).thenReturn(Optional.of(row));
    var service =
        new TemporaryAssets(
            repo,
            requests,
            storage,
            Clock.systemUTC(),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    service.expireDue();
    verify(storage).discardNew(asset.objectKey());
    verify(repo).expired(eq(asset.ownerId()), eq(asset.id()), anyString(), any());
    verify(requests).expiredUnpublishedTemporary(any(), eq(32));
    verifyNoMoreInteractions(requests);
  }

  @Test
  void filterStoredTemporaryIdsHandlesEmptyInputsAndDelegatesValidIds() {
    var mapper = mock(EphemeralMapper.class);
    var repository = new MybatisEphemeralObjects(mapper);
    var requests = mock(AssetUploadRequests.class);
    var storage = mock(ObjectStorage.class);
    Instant now = Instant.parse("2026-11-18T00:00:00Z");
    var service =
        new TemporaryAssets(
            repository,
            requests,
            storage,
            Clock.fixed(now, ZoneOffset.UTC),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));

    assertThat(service.filterStoredTemporaryIds("owner-1", null)).isEmpty();
    assertThat(service.filterStoredTemporaryIds("owner-1", List.of())).isEmpty();
    assertThat(service.filterStoredTemporaryIds("owner-1", Arrays.asList(null, "  "))).isEmpty();
    assertThat(service.filterStoredTemporaryIds(" ", List.of("id-1"))).isEmpty();
    assertThat(repository.filterStoredIds("owner-1", List.of(), now)).isEmpty();
    verifyNoInteractions(mapper);

    when(mapper.filterStoredIds("owner-1", List.of("id-1", "id-2"), now))
        .thenReturn(List.of("id-1"));
    Set<String> filtered =
        service.filterStoredTemporaryIds("owner-1", Arrays.asList("id-1", "id-1", null, "id-2"));
    assertThat(filtered).containsExactly("id-1");
    verify(mapper).filterStoredIds("owner-1", List.of("id-1", "id-2"), now);
  }

  @Test
  void mappersExposeSnapshotOrphanFilterAndStoredTemporaryIdsSql() {
    Configuration configuration = new Configuration();
    configuration.addMapper(AssetUploadMapper.class);
    configuration.addMapper(EphemeralMapper.class);

    String orphanSql =
        configuration
            .getMappedStatement(AssetUploadMapper.class.getName() + ".expiredUnpublishedTemporary")
            .getBoundSql(Map.of("now", Instant.EPOCH, "limit", 32))
            .getSql();
    assertThat(orphanSql).contains("r.temporary_area IN ('runs', 'snapshots')");

    String filterSql =
        configuration
            .getMappedStatement(EphemeralMapper.class.getName() + ".filterStoredIds")
            .getBoundSql(
                Map.of("owner", "owner-1", "ids", List.of("id-1", "id-2"), "now", Instant.EPOCH))
            .getSql();
    assertThat(filterSql)
        .contains("owner_id = ?")
        .contains("state = 'stored'")
        .contains("expires_at > ?")
        .contains("id IN");
  }

  @Test
  void expireDueRecoversAndExpiresOrphanedSnapshotUploadAfterDeadline() {
    String owner = UUID.randomUUID().toString();
    String operation = UUID.randomUUID().toString();
    Instant created = Instant.parse("2026-11-01T00:00:00Z");
    Instant now = created.plus(Duration.ofDays(8));
    byte[] payload = new byte[] {1, 2, 3};
    Asset snapshotAsset =
        Asset.preparePlaced(
            owner,
            "workspace.tar",
            "application/x-tar",
            payload,
            created,
            new TaskFilePlacement(
                UUID.randomUUID().toString(),
                UUID.randomUUID().toString(),
                TaskFileArea.SNAPSHOTS,
                UUID.randomUUID().toString(),
                "workspace.tar"));
    EphemeralObject orphan =
        EphemeralObject.builder()
            .asset(snapshotAsset)
            .operationId(operation)
            .state(TemporaryAssetState.STORED)
            .expiresAt(created.plus(Duration.ofDays(7)))
            .build();
    var repo = mock(EphemeralObjects.class);
    var requests = mock(AssetUploadRequests.class);
    var storage = mock(ObjectStorage.class);
    when(requests.expiredUnpublishedTemporary(now, 32)).thenReturn(List.of(orphan));
    when(requests.find(owner, operation)).thenReturn(Optional.of(snapshotAsset));
    when(repo.find(owner, snapshotAsset.id()))
        .thenReturn(Optional.empty())
        .thenReturn(Optional.of(orphan))
        .thenReturn(Optional.of(orphan.expired("expire-op", now)));
    when(storage.exists(snapshotAsset.objectKey())).thenReturn(true);
    when(storage.read(snapshotAsset.objectKey(), snapshotAsset.size())).thenReturn(payload);
    when(repo.expiredDue(now, 32)).thenReturn(List.of());

    var service =
        new TemporaryAssets(
            repo,
            requests,
            storage,
            Clock.fixed(now, ZoneOffset.UTC),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    service.expireDue();

    verify(repo).publish(argThat(obj -> obj.asset().id().equals(snapshotAsset.id())));
    verify(storage).discardNew(snapshotAsset.objectKey());
    verify(repo).expired(eq(owner), eq(snapshotAsset.id()), anyString(), eq(now));
  }

  @Test
  void scheduledCleanupDelegatesToMaintenanceApiAndIsolatesTransientErrors() throws Exception {
    AssetMaintenanceApi maintenance = mock(AssetMaintenanceApi.class);
    TemporaryAssetCleanup cleanup = new TemporaryAssetCleanup(maintenance);

    cleanup.cleanExpired();
    verify(maintenance).expireDue();

    doThrow(new IllegalStateException("temporary failure")).when(maintenance).expireDue();
    assertThatCode(cleanup::cleanExpired).doesNotThrowAnyException();

    ConditionalOnProperty conditional =
        TemporaryAssetCleanup.class.getAnnotation(ConditionalOnProperty.class);
    assertThat(conditional).isNotNull();
    assertThat(conditional.prefix()).isEqualTo("backend.asset");
    assertThat(conditional.name()).containsExactly("enabled");
    assertThat(conditional.havingValue()).isEqualTo("true");
    assertThat(TemporaryAssetCleanup.class.isAnnotationPresent(EnableScheduling.class)).isTrue();

    Method cleanMethod = TemporaryAssetCleanup.class.getMethod("cleanExpired");
    Scheduled scheduled = cleanMethod.getAnnotation(Scheduled.class);
    assertThat(scheduled).isNotNull();
    assertThat(scheduled.fixedDelay()).isEqualTo(60000);
    assertThat(scheduled.initialDelay()).isEqualTo(60000);
    Transactional transactional = cleanMethod.getAnnotation(Transactional.class);
    assertThat(transactional).isNotNull();
    assertThat(transactional.propagation()).isEqualTo(Propagation.NOT_SUPPORTED);
  }
}
