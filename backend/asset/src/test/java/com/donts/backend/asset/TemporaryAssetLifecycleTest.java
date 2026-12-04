package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.application.TemporaryAssets;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class TemporaryAssetLifecycleTest {
  @Test
  void expirationPreservesAuditAndNeverPublishesIntoPermanentAssets() {
    Map<String, Asset> reservations = new HashMap<>();
    Map<String, byte[]> bytes = new HashMap<>();
    Map<String, EphemeralObject> rows = new HashMap<>();
    Map<String, String> expirationOps = new HashMap<>();
    AssetUploadRequests requests =
        (owner, op, candidate) -> reservations.computeIfAbsent(op, ignored -> candidate);
    EphemeralObjects repository =
        new EphemeralObjects() {
          public Optional<EphemeralObject> find(String owner, String id) {
            return Optional.ofNullable(rows.get(id))
                .filter(row -> row.asset().ownerId().equals(owner));
          }

          public void publish(EphemeralObject row) {
            rows.putIfAbsent(row.asset().id(), row);
          }

          public void reserveExpiration(String owner, String op, String id) {
            String original = expirationOps.putIfAbsent(op, id);
            if (original != null && !original.equals(id)) {
              throw new IllegalArgumentException();
            }
          }

          public void expired(String owner, String id, String op, Instant now) {
            rows.computeIfPresent(id, (key, row) -> row.expired(op, now));
          }
        };
    ObjectStorage storage =
        new ObjectStorage() {
          public void putNew(String key, String type, byte[] value) {
            bytes.putIfAbsent(key, value.clone());
          }

          public byte[] read(String key, long size) {
            return bytes.get(key).clone();
          }

          public void discardNew(String key) {
            bytes.remove(key);
            throw new IllegalStateException("lost DELETE response");
          }

          public boolean exists(String key) {
            return bytes.containsKey(key);
          }
        };
    TemporaryAssets service =
        new TemporaryAssets(
            repository,
            requests,
            storage,
            Clock.systemUTC(),
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    var placement =
        new TaskFilePlacement(
            AgentAssetPlacementTest.CONVERSATION,
            AgentAssetPlacementTest.TASK,
            TaskFileArea.SNAPSHOTS,
            AgentAssetPlacementTest.SLOT,
            "workspace.tar");
    String operation = UUID.randomUUID().toString();
    var first =
        service.putTemporary(
            AgentAssetPlacementTest.OWNER,
            operation,
            placement,
            "workspace.tar",
            "application/x-tar",
            new byte[] {1, 2});
    assertThat(service.readTemporary(AgentAssetPlacementTest.OWNER, first.id()).bytes())
        .containsExactly(1, 2);
    assertThatThrownBy(() -> service.readTemporary(UUID.randomUUID().toString(), first.id()))
        .isInstanceOf(BusinessException.class);
    service.expireTemporary(
        AgentAssetPlacementTest.OWNER, UUID.randomUUID().toString(), first.id());
    assertThat(bytes).isEmpty();
    assertThat(rows).hasSize(1);
    assertThat(rows.get(first.id()).state()).isEqualTo(TemporaryAssetState.EXPIRED);
    assertThat(
            service
                .putTemporary(
                    AgentAssetPlacementTest.OWNER,
                    operation,
                    placement,
                    "workspace.tar",
                    "application/x-tar",
                    new byte[] {1, 2})
                .state())
        .isEqualTo("expired");
    assertThat(bytes).isEmpty();
    assertThatThrownBy(() -> service.readTemporary(AgentAssetPlacementTest.OWNER, first.id()))
        .isInstanceOf(BusinessException.class);
    var input =
        new TaskFilePlacement(
            AgentAssetPlacementTest.CONVERSATION,
            AgentAssetPlacementTest.TASK,
            TaskFileArea.INPUTS,
            AgentAssetPlacementTest.SLOT,
            "data.csv");
    assertThatThrownBy(
            () ->
                service.putTemporary(
                    AgentAssetPlacementTest.OWNER,
                    UUID.randomUUID().toString(),
                    input,
                    "data.csv",
                    "text/plain",
                    new byte[] {1}))
        .isInstanceOf(BusinessException.class);
    var output =
        new TaskFilePlacement(
            AgentAssetPlacementTest.CONVERSATION,
            AgentAssetPlacementTest.TASK,
            TaskFileArea.OUTPUTS,
            AgentAssetPlacementTest.SLOT,
            "outputs/chart.png");
    assertThatThrownBy(
            () ->
                service.putTemporary(
                    AgentAssetPlacementTest.OWNER,
                    UUID.randomUUID().toString(),
                    output,
                    "chart.png",
                    "image/png",
                    new byte[] {1}))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void outputsPlacementReservesPermanentManagedUploadWithoutTemporaryArea() {
    var mapper =
        mock(
            com.donts.backend.asset.infrastructure.persistence.uploadrequest.AssetUploadMapper
                .class);
    var repo =
        new com.donts.backend.asset.infrastructure.persistence.uploadrequest
            .MybatisAssetUploadRequests(mapper);
    var placement =
        new TaskFilePlacement(
            AgentAssetPlacementTest.CONVERSATION,
            AgentAssetPlacementTest.TASK,
            TaskFileArea.OUTPUTS,
            AgentAssetPlacementTest.SLOT,
            "outputs/chart.png");
    var candidate =
        Asset.preparePlaced(
            AgentAssetPlacementTest.OWNER,
            "chart.png",
            "image/png",
            new byte[] {1, 2, 3},
            Instant.parse("2026-11-20T00:00:00Z"),
            placement);
    var operation = UUID.randomUUID().toString();
    var captured =
        org.mockito.ArgumentCaptor.forClass(
            com.donts.backend.asset.infrastructure.persistence.uploadrequest.AssetUploadRequestRow
                .class);
    when(mapper.find(AgentAssetPlacementTest.OWNER, operation))
        .thenReturn(com.donts.backend.common.json.JsonUtils.toJson(candidate));

    Asset reserved =
        repo.reservePlaced(AgentAssetPlacementTest.OWNER, operation, candidate, placement);

    verify(mapper).reserve(captured.capture());
    assertThat(captured.getValue().temporaryArea()).isNull();
    assertThat(captured.getValue().temporaryDeadline()).isNull();
    assertThat(captured.getValue().managedKey()).isEqualTo(candidate.objectKey());
    assertThat(reserved.id()).isEqualTo(candidate.id());
  }
}
