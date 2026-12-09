package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetReferenceChecker;
import com.donts.backend.asset.application.AssetService;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.asset.infrastructure.persistence.metadata.AssetMapper;
import com.donts.backend.asset.infrastructure.persistence.metadata.MybatisAssets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class MybatisAssetsLockingTest {
  private final Clock clock = Clock.fixed(Instant.parse("2026-12-09T00:00:00Z"), ZoneOffset.UTC);

  @Test
  void deleteOwnedIfUnreferencedLocksRowBeforeCheckingCrossModuleReferences() {
    AssetMapper mapper = mock(AssetMapper.class);
    AssetReferenceChecker checker = mock(AssetReferenceChecker.class);
    MybatisAssets repository = new MybatisAssets(mapper, checker);

    when(mapper.lockOwnedForUpdate("alice", "asset-1")).thenReturn("asset-1");
    when(checker.isReferenced("alice", "asset-1")).thenReturn(false);
    when(mapper.deleteOwnedIfUnreferenced("alice", "asset-1")).thenReturn(1);

    assertThat(repository.deleteOwnedIfUnreferenced("alice", "asset-1")).isTrue();
    InOrder order = inOrder(mapper, checker);
    order.verify(mapper).lockOwnedForUpdate("alice", "asset-1");
    order.verify(checker).isReferenced("alice", "asset-1");
    order.verify(mapper).deleteOwnedIfUnreferenced("alice", "asset-1");
  }

  @Test
  void deleteOwnedIfUnreferencedSkipsCheckAndDeleteWhenRowLockMisses() {
    AssetMapper mapper = mock(AssetMapper.class);
    AssetReferenceChecker checker = mock(AssetReferenceChecker.class);
    MybatisAssets repository = new MybatisAssets(mapper, checker);

    when(mapper.lockOwnedForUpdate("alice", "missing")).thenReturn(null);

    assertThat(repository.deleteOwnedIfUnreferenced("alice", "missing")).isFalse();
    verify(checker, never()).isReferenced(anyString(), anyString());
    verify(mapper, never()).deleteOwnedIfUnreferenced(anyString(), anyString());
  }

  @Test
  void deleteOwnedIfUnreferencedSkipsDeleteWhenCrossModuleReferenceExists() {
    AssetMapper mapper = mock(AssetMapper.class);
    AssetReferenceChecker checker = mock(AssetReferenceChecker.class);
    MybatisAssets repository = new MybatisAssets(mapper, checker);

    when(mapper.lockOwnedForUpdate("alice", "asset-1")).thenReturn("asset-1");
    when(checker.isReferenced("alice", "asset-1")).thenReturn(true);

    assertThat(repository.deleteOwnedIfUnreferenced("alice", "asset-1")).isFalse();
    verify(mapper, never()).deleteOwnedIfUnreferenced(anyString(), anyString());
  }

  @Test
  void assetServiceLocksForKeyShareOnlyInsideReadWriteTransaction() {
    AssetRepository repository = mock(AssetRepository.class);
    ObjectStorage storage = mock(ObjectStorage.class);
    AssetService service =
        new AssetService(
            repository,
            storage,
            clock,
            new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
    Asset asset =
        Asset.create("alice", "photo.png", "image/png", new byte[] {1, 2}, clock.instant());

    when(repository.findOwned("alice", asset.id())).thenReturn(Optional.of(asset));
    when(repository.findOwnedForKeyShare("alice", asset.id())).thenReturn(Optional.of(asset));
    when(repository.listOwned("alice", List.of(asset.id()))).thenReturn(List.of(asset));
    when(repository.listOwnedForKeyShare("alice", List.of(asset.id()))).thenReturn(List.of(asset));

    // 1. 非事务上下文走普通读取，不加行锁。
    service.get("alice", asset.id());
    service.requireOwned("alice", List.of(asset.id()));
    verify(repository).findOwned("alice", asset.id());
    verify(repository).listOwned("alice", List.of(asset.id()));
    verify(repository, never()).findOwnedForKeyShare(anyString(), anyString());
    verify(repository, never()).listOwnedForKeyShare(anyString(), anyList());

    // 2. 只读事务走普通读取，避免 PostgreSQL READ ONLY 事务执行 FOR KEY SHARE 报错。
    TransactionSynchronizationManager.setActualTransactionActive(true);
    TransactionSynchronizationManager.setCurrentTransactionReadOnly(true);
    try {
      service.requireOwned("alice", List.of(asset.id()));
      verify(repository, never()).listOwnedForKeyShare(anyString(), anyList());
    } finally {
      TransactionSynchronizationManager.setCurrentTransactionReadOnly(false);
      TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    // 3. 读写事务走 FOR KEY SHARE，防止写入引用与并发删除交错。
    TransactionSynchronizationManager.setActualTransactionActive(true);
    TransactionSynchronizationManager.setCurrentTransactionReadOnly(false);
    try {
      service.get("alice", asset.id());
      service.requireOwned("alice", List.of(asset.id()));
      verify(repository).findOwnedForKeyShare("alice", asset.id());
      verify(repository).listOwnedForKeyShare("alice", List.of(asset.id()));
    } finally {
      TransactionSynchronizationManager.setCurrentTransactionReadOnly(false);
      TransactionSynchronizationManager.setActualTransactionActive(false);
    }
  }
}
