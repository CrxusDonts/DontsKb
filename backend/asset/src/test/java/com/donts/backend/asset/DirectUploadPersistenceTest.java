package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.model.DirectUpload;
import com.donts.backend.asset.domain.model.DirectUploadStatus;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.infrastructure.persistence.directupload.DirectUploadMapper;
import com.donts.backend.asset.infrastructure.persistence.directupload.DirectUploadRow;
import com.donts.backend.asset.infrastructure.persistence.directupload.MybatisDirectUploads;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.OwnerLockApi;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;

class DirectUploadPersistenceTest {
  /**
   * 固定确认时刻，测试锁等待后再次校验过期规则。
   */
  private final Instant now = Instant.parse("2026-11-08T00:00:00Z");

  /**
   * 模拟 SQL；事务、行锁和并发另由 PostgreSQL 集成测试验证。
   */
  private final DirectUploadMapper mapper = mock(DirectUploadMapper.class);

  /**
   * 模拟保存已发布的附件元数据。
   */
  private final AssetRepository assets = mock(AssetRepository.class);

  /**
   * 模拟跨模块咨询锁契约。
   */
  private final OwnerLockApi ownerLocks = mock(OwnerLockApi.class);

  /**
   * 被测上传会话仓储。
   */
  private final MybatisDirectUploads repository =
      new MybatisDirectUploads(mapper, assets, ownerLocks, Clock.fixed(now, ZoneOffset.UTC));

  @Test
  void sameOwnerOperationReturnsOriginalAndConflictingInputCannotAllocateNewAsset() {
    Asset first = Asset.create("alice", "file", "text/plain", new byte[] {1}, now);
    when(ownerLocks.lockOwner("asset.direct-upload", "alice")).thenReturn(true);
    when(mapper.findOperation("alice", "operation"))
        .thenReturn(row(first, "pending", now.plusSeconds(600)));
    Asset retry = Asset.create("alice", "file", "text/plain", new byte[] {1}, now.plusSeconds(5));
    DirectUpload result = repository.reserve("operation", retry, now.plusSeconds(900), now);
    assertThat(result.prepared().id()).isEqualTo(first.id());
    assertThat(result.expiresAt()).isEqualTo(now.plusSeconds(600));
    Asset conflict = Asset.create("alice", "file", "text/plain", new byte[] {2}, now);
    assertThatThrownBy(() -> repository.reserve("operation", conflict, now.plusSeconds(900), now))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    verify(mapper, never()).insert(any());
    verify(mapper, never()).pendingCount(anyString(), any());
  }

  @Test
  void missingOwnerAdvisoryLockRejectsReservationBeforeQueryingDirectUploads() {
    Asset asset = Asset.create("missing", "file", null, new byte[0], now);
    when(ownerLocks.lockOwner("asset.direct-upload", "missing")).thenReturn(false);

    assertThatThrownBy(() -> repository.reserve("operation", asset, now.plusSeconds(600), now))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    verifyNoInteractions(mapper);
  }

  @Test
  void twentiethPendingTicketBlocksNewReservationButNineteenAllowsIt() {
    Asset asset = Asset.create("alice", "file", null, new byte[0], now);
    when(ownerLocks.lockOwner("asset.direct-upload", "alice")).thenReturn(true);
    when(mapper.pendingCount("alice", now)).thenReturn(20);
    assertThatThrownBy(() -> repository.reserve("operation", asset, now.plusSeconds(600), now))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.RATE_LIMITED));
    verify(mapper, never()).insert(any());
    when(mapper.pendingCount("alice", now)).thenReturn(19);
    when(mapper.insert(any())).thenReturn(1);
    assertThat(repository.reserve("operation", asset, now.plusSeconds(600), now).prepared().id())
        .isEqualTo(asset.id());
  }

  @Test
  void completionRechecksAfterLockAndNeverPublishesDeletingOrExpiredTicket() {
    Asset asset = Asset.create("alice", "file", null, new byte[0], now);
    when(mapper.lockOwned("alice", asset.id())).thenReturn(row(asset, "pending", now));
    String assetId = asset.id();
    Instant beforeExpiry = now.minusSeconds(1);
    assertThatThrownBy(() -> repository.complete("alice", assetId, beforeExpiry))
        .isInstanceOf(BusinessException.class);
    when(mapper.lockOwned("alice", asset.id()))
        .thenReturn(row(asset, "deleting", now.plusSeconds(600)));
    assertThatThrownBy(() -> repository.complete("alice", assetId, now))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(assets);
  }

  @Test
  void completingAndRepeatingPublicationUsesSamePreparedMetadata() {
    Asset asset = Asset.create("alice", "file", null, new byte[0], now);
    when(mapper.lockOwned("alice", asset.id()))
        .thenReturn(row(asset, "pending", now.plusSeconds(600)));
    when(mapper.complete(asset.id())).thenReturn(1);
    assertThat(repository.complete("alice", asset.id(), now).status())
        .isEqualTo(DirectUploadStatus.COMPLETED);
    verify(assets).insert(asset);
    when(mapper.lockOwned("alice", asset.id()))
        .thenReturn(row(asset, "completed", now.minusSeconds(600)));
    assertThat(repository.complete("alice", asset.id(), now).prepared()).isEqualTo(asset);
    verify(assets, times(1)).insert(asset);
  }

  @Test
  void cleanupUsesOneHourGraceAndSixtySecondRetryLeaseWithBoundedBatch() {
    when(mapper.claimExpired(now, now.minusSeconds(3600), now.minusSeconds(60), 20))
        .thenReturn(List.of());
    assertThat(repository.claimExpired(now, 200)).isEmpty();
    verify(mapper).claimExpired(now, now.minusSeconds(3600), now.minusSeconds(60), 20);
  }

  private DirectUploadRow row(Asset asset, String status, Instant expiresAt) {
    return DirectUploadRow.builder()
        .ownerId(asset.ownerId())
        .operationId("operation")
        .assetId(asset.id())
        .prepared(JsonUtils.toJson(asset))
        .status(status)
        .expiresAt(expiresAt)
        .build();
  }
}
