package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.application.*;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.*;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.common.error.BusinessException;
import java.time.Clock;
import java.util.*;
import org.junit.jupiter.api.Test;

class ManagedAssetLifecycleTest {
  final Map<String, Asset> rows = new HashMap<>();
  final Map<String, Asset> operations = new HashMap<>();
  final Map<String, byte[]> objects = new HashMap<>();
  final AssetRepository repository =
      new AssetRepository() {
        public void insert(Asset a) {
          rows.put(a.id(), a);
        }

        public Optional<Asset> findOwned(String owner, String id) {
          return Optional.ofNullable(rows.get(id)).filter(a -> a.ownerId().equals(owner));
        }

        public List<Asset> listOwned(String owner, List<String> ids) {
          return rows.values().stream()
              .filter(a -> a.ownerId().equals(owner) && ids.contains(a.id()))
              .toList();
        }
      };
  final ObjectStorage storage =
      new ObjectStorage() {
        public void putNew(String key, String type, byte[] bytes) {
          objects.putIfAbsent(key, bytes.clone());
          throw new IllegalStateException("lost PUT response");
        }

        public byte[] read(String key, long size) {
          return Objects.requireNonNull(objects.get(key)).clone();
        }

        public void discardNew(String key) {
          throw new AssertionError("Never delete unknown permanent result");
        }
      };
  final AssetUploadRequests requests =
      (owner, operation, candidate) ->
          operations.computeIfAbsent(owner + operation, ignored -> candidate);
  final IdempotentAssetUploads uploads =
      new IdempotentAssetUploads(repository, storage, requests, Clock.systemUTC());

  @Test
  void unknownPutReusesReservedKeyAndDifferentPlacementConflicts() {
    String op = UUID.randomUUID().toString();
    var place =
        new ArtifactFilePlacement(
            AgentAssetPlacementTest.SLOT, 1, ArtifactFileArea.SOURCE, "scripts/main.py");
    var first =
        uploads.uploadOnce(
            AgentAssetPlacementTest.OWNER, op, place, "main.py", "text/plain", new byte[] {1, 2});
    assertThat(
            uploads
                .uploadOnce(
                    AgentAssetPlacementTest.OWNER,
                    op,
                    place,
                    "main.py",
                    "text/plain",
                    new byte[] {1, 2})
                .id())
        .isEqualTo(first.id());
    assertThat(objects).hasSize(1);
    assertThat(objects.keySet())
        .containsExactly(
            "agent/"
                + AgentAssetPlacementTest.OWNER
                + "/artifacts/"
                + AgentAssetPlacementTest.SLOT
                + "/versions/v1/source/scripts/main.py");
    assertThatThrownBy(
            () ->
                uploads.uploadOnce(
                    AgentAssetPlacementTest.OWNER,
                    op,
                    new ArtifactFilePlacement(
                        AgentAssetPlacementTest.SLOT,
                        2,
                        ArtifactFileArea.SOURCE,
                        "scripts/main.py"),
                    "main.py",
                    "text/plain",
                    new byte[] {1, 2}))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                uploads.uploadOnce(
                    AgentAssetPlacementTest.OWNER, op, "main.py", "text/plain", new byte[] {1, 2}))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void permanentUploadRejectsTemporaryAreasBeforeStorage() {
    var place =
        new TaskFilePlacement(
            AgentAssetPlacementTest.CONVERSATION,
            AgentAssetPlacementTest.TASK,
            TaskFileArea.RUNS,
            AgentAssetPlacementTest.SLOT,
            "output.log");
    assertThatThrownBy(
            () ->
                uploads.uploadOnce(
                    AgentAssetPlacementTest.OWNER,
                    UUID.randomUUID().toString(),
                    place,
                    "output.log",
                    "text/plain",
                    new byte[] {1}))
        .isInstanceOf(BusinessException.class);
    assertThat(objects).isEmpty();
    assertThat(operations).isEmpty();
  }
}
