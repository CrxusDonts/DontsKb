package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.approval.ApprovalSettingsService;
import com.donts.backend.agent.application.approval.dto.ApprovalSettingsCommand;
import com.donts.backend.agent.application.approval.dto.ApprovalSettingsView;
import com.donts.backend.agent.application.approval.port.ApprovalSettingsStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ApprovalSettingsServiceTest {
  @Test
  void readsDefaultSavesWithCasReplaysAndRejectsConflicts() {
    class MemoryStore implements ApprovalSettingsStore {
      ApprovalSettingsView current;
      final Map<String, String> fingerprints = new HashMap<>();
      final Map<String, ApprovalSettingsView> receipts = new HashMap<>();

      @Override
      public Optional<ApprovalSettingsView> find(String ownerId) {
        return Optional.ofNullable(current);
      }

      @Override
      public long lock(String ownerId) {
        return current == null ? 0L : current.revision();
      }

      @Override
      public Optional<ApprovalSettingsView> findOperation(
          String ownerId, String operationId, String fingerprint) {
        String key = ownerId + ":" + operationId;
        String stored = fingerprints.get(key);
        if (stored == null) {
          return Optional.empty();
        }
        if (!stored.equals(fingerprint)) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        return Optional.ofNullable(receipts.get(key));
      }

      @Override
      public ApprovalSettingsView save(String ownerId, long expectedRevision, ApprovalMode mode) {
        current = new ApprovalSettingsView(mode.getCode(), expectedRevision + 1, Instant.now());
        return current;
      }

      @Override
      public void recordOperation(
          String ownerId, String operationId, String fingerprint, ApprovalSettingsView receipt) {
        String key = ownerId + ":" + operationId;
        fingerprints.put(key, fingerprint);
        receipts.put(key, receipt);
      }
    }

    ApprovalSettingsService service = new ApprovalSettingsService(new MemoryStore());
    ApprovalSettingsView initial = service.get("owner-1");
    assertThat(initial.defaultMode()).isEqualTo("default");
    assertThat(initial.revision()).isZero();
    assertThat(service.resolveDefaultMode("owner-1")).isEqualTo(ApprovalMode.DEFAULT);

    String op1 = UUID.randomUUID().toString();
    ApprovalSettingsView saved =
        service.save("owner-1", new ApprovalSettingsCommand(op1, 0L, "bypass"));
    assertThat(saved.defaultMode()).isEqualTo("bypass");
    assertThat(saved.revision()).isEqualTo(1L);
    assertThat(service.resolveDefaultMode("owner-1")).isEqualTo(ApprovalMode.BYPASS);

    ApprovalSettingsView replay =
        service.save("owner-1", new ApprovalSettingsCommand(op1, 0L, "bypass"));
    assertThat(replay).isEqualTo(saved);

    assertThatThrownBy(
            () -> service.save("owner-1", new ApprovalSettingsCommand(op1, 0L, "default")))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.OPERATION_CONFLICT);

    assertThatThrownBy(
            () ->
                service.save(
                    "owner-1",
                    new ApprovalSettingsCommand(UUID.randomUUID().toString(), 0L, "default")))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);
  }
}
