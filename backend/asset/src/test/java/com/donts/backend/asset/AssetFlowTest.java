package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.application.AssetService;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class AssetFlowTest {
  /**
   * 固定上传时刻，避免元数据断言依赖机器时间。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 模拟按账号读取和保存附件元数据。
   */
  private final AssetRepository repository = mock(AssetRepository.class);

  /**
   * 模拟对象存储，附件规则由服务执行。
   */
  private final ObjectStorage storage = mock(ObjectStorage.class);

  /**
   * 被测附件服务。
   */
  private final AssetService service =
      new AssetService(
          repository,
          storage,
          clock,
          new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));

  @Test
  void uploadsImmutableOwnedBytesAndReturnsOnlyPublicMetadata() {
    byte[] content = "原始附件".getBytes(StandardCharsets.UTF_8);
    AssetView result = service.upload("alice", "笔记.txt", "text/plain", content);

    ArgumentCaptor<Asset> submitted = ArgumentCaptor.forClass(Asset.class);
    verify(repository).insert(submitted.capture());
    Asset stored = submitted.getValue();
    assertThat(stored.ownerId()).isEqualTo("alice");
    assertThat(stored.objectKey()).startsWith("objects/").doesNotContain("笔记.txt");
    assertThat(stored.sha256()).isEqualTo(Asset.sha256(content));
    ArgumentCaptor<byte[]> uploadedBytes = ArgumentCaptor.forClass(byte[].class);
    verify(storage).putNew(eq(stored.objectKey()), eq("text/plain"), uploadedBytes.capture());
    assertThat(uploadedBytes.getValue()).containsExactly(content);
    assertThat(result.id()).isEqualTo(stored.id());
    assertThat(result.fileName()).isEqualTo("笔记.txt");
    assertThat(result.size()).isEqualTo(content.length);
    assertThat(result.createdAt()).isEqualTo(clock.instant());
    content[0] = 0;
    assertThat(Asset.sha256(uploadedBytes.getValue())).isEqualTo(result.sha256());
    assertThat(stored.sha256()).isEqualTo(result.sha256());
  }

  @Test
  void sameFilenameAndContentStillCreateDistinctImmutableObjects() {
    AssetView first = service.upload("alice", "same.txt", null, new byte[] {1});
    AssetView second = service.upload("alice", "same.txt", null, new byte[] {1});
    assertThat(first.id()).isNotEqualTo(second.id());
    assertThat(first.contentType()).isEqualTo("application/octet-stream");
    ArgumentCaptor<Asset> submitted = ArgumentCaptor.forClass(Asset.class);
    verify(repository, times(2)).insert(submitted.capture());
    assertThat(submitted.getAllValues().get(0).objectKey())
        .isNotEqualTo(submitted.getAllValues().get(1).objectKey());
  }

  @Test
  void rejectsOversizeAndUnsafeMetadataBeforeAnyExternalWrite() {
    assertError(
        ErrorCode.PAYLOAD_TOO_LARGE,
        () -> service.upload("alice", "large.bin", null, new byte[Asset.MAX_BYTES + 1]));
    for (String name :
        new String[] {
          "", "../private", "line\r\nname", String.valueOf((char) 0), String.valueOf((char) 0xD800)
        }) {
      assertError(ErrorCode.INVALID_INPUT, () -> service.upload("alice", name, null, new byte[0]));
    }
    assertError(
        ErrorCode.INVALID_INPUT,
        () -> service.upload("alice", "file", "text/html\r\nx:y", new byte[0]));
    assertError(ErrorCode.INVALID_INPUT, () -> service.upload("alice", "file", null, null));
    verify(storage, never()).putNew(anyString(), anyString(), any());
    verify(repository, never()).insert(any());
  }

  @Test
  void unreadableOrForeignMetadataNeverReachesObjectStorage() {
    when(repository.findOwned("bob", "private-id")).thenReturn(Optional.empty());
    assertError(ErrorCode.NOT_FOUND, () -> service.get("bob", "private-id"));
    assertError(ErrorCode.NOT_FOUND, () -> service.read("bob", "private-id"));
    verify(storage, never()).read(anyString(), anyLong());
  }

  @Test
  void readsOnlyAfterOwnershipAndChecksActualLengthAndDigest() {
    byte[] original = {1, 2, 3};
    Asset stored = Asset.create("alice", "private.bin", null, original, clock.instant());
    when(repository.findOwned("alice", stored.id())).thenReturn(Optional.of(stored));
    when(storage.read(stored.objectKey(), stored.size())).thenReturn(original);
    AssetDownload downloaded = service.read("alice", stored.id());
    assertThat(downloaded.bytes()).containsExactly(original);
    byte[] returned = downloaded.bytes();
    returned[0] = 9;
    assertThat(downloaded.bytes()).containsExactly(new byte[] {1, 2, 3});

    when(storage.read(stored.objectKey(), stored.size())).thenReturn(new byte[] {1});
    assertError(ErrorCode.INTERNAL_ERROR, () -> service.read("alice", stored.id()));
    when(storage.read(stored.objectKey(), stored.size())).thenReturn(new byte[] {3, 2, 1});
    assertError(ErrorCode.INTERNAL_ERROR, () -> service.read("alice", stored.id()));
  }

  @Test
  void downloadValuesCompareContentAndKeepStableHashesAcrossExternalMutation() {
    AssetView metadata =
        AssetView.builder()
            .id("asset")
            .fileName("private.bin")
            .contentType("application/octet-stream")
            .size(3)
            .sha256("digest")
            .createdAt(clock.instant())
            .build();
    byte[] original = {1, 2, 3};
    AssetDownload first = new AssetDownload(metadata, original);
    AssetDownload same = new AssetDownload(metadata, new byte[] {1, 2, 3});
    int initialHash = first.hashCode();
    original[0] = 9;
    first.bytes()[1] = 8;

    assertThat(first).isEqualTo(same);
    assertThat(same).isEqualTo(first);
    assertThat(first.hashCode()).isEqualTo(same.hashCode()).isEqualTo(initialHash);
    assertThat(first).isNotEqualTo(new AssetDownload(metadata, new byte[] {3, 2, 1}));
    AssetView otherMetadata =
        AssetView.builder()
            .id("other")
            .fileName("private.bin")
            .contentType("application/octet-stream")
            .size(3)
            .sha256("digest")
            .createdAt(clock.instant())
            .build();
    assertThat(first).isNotEqualTo(new AssetDownload(otherMetadata, new byte[] {1, 2, 3}));
    assertThat(first.bytes()).containsExactly((byte) 1, (byte) 2, (byte) 3);
    assertThat(first).hasToString("AssetDownload[assetId=asset, bytes=REDACTED]");
  }

  @Test
  void failedObjectWriteCannotPublishMetadataOrDeleteUnknownObjects() {
    BusinessException unavailable = new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    doThrow(unavailable).when(storage).putNew(anyString(), anyString(), any());
    assertThatThrownBy(() -> service.upload("alice", "file.bin", null, new byte[] {1}))
        .isSameAs(unavailable);
    verify(repository, never()).insert(any());
    verify(storage, never()).discardNew(anyString());
  }

  @Test
  void failedMetadataInsertCompensatesOnlyTheNewObject() {
    IllegalStateException original = new IllegalStateException("database unavailable");
    doThrow(original).when(repository).insert(any());
    assertThatThrownBy(() -> service.upload("alice", "file.bin", null, new byte[] {1}))
        .isSameAs(original);
    ArgumentCaptor<Asset> attempted = ArgumentCaptor.forClass(Asset.class);
    verify(repository).insert(attempted.capture());
    verify(storage).discardNew(attempted.getValue().objectKey());
  }

  @Test
  void cleanupFailureRetainsOriginalDatabaseFailureAndItsSuppressedCause() {
    IllegalStateException original = new IllegalStateException("database unavailable");
    IllegalStateException cleanup = new IllegalStateException("storage unavailable");
    doThrow(original).when(repository).insert(any());
    doThrow(cleanup).when(storage).discardNew(anyString());
    assertThatThrownBy(() -> service.upload("alice", "file.bin", null, new byte[] {1}))
        .isSameAs(original);
    assertThat(original.getSuppressed()).containsExactly(cleanup);
  }

  @Test
  void ambiguousDatabaseCommitNeverDeletesAnAlreadyPublishedObject() {
    AtomicReference<Asset> committed = new AtomicReference<>();
    IllegalStateException original = new IllegalStateException("commit response unavailable");
    doAnswer(
            invocation -> {
              committed.set(invocation.getArgument(0));
              throw original;
            })
        .when(repository)
        .insert(any());
    when(repository.findOwned(eq("alice"), anyString()))
        .thenAnswer(invocation -> Optional.ofNullable(committed.get()));

    assertThatThrownBy(() -> service.upload("alice", "file.bin", null, new byte[] {1}))
        .isSameAs(original);
    verify(storage, never()).discardNew(anyString());
  }

  @Test
  void batchMetadataUsesOneOwnedQueryAndPreservesDeduplicatedInputOrder() {
    Asset first = Asset.create("alice", "first.bin", null, new byte[] {1}, clock.instant());
    Asset second = Asset.create("alice", "second.bin", null, new byte[] {2}, clock.instant());
    List<String> requested = List.of(first.id(), second.id(), first.id(), "foreign-or-missing");
    List<String> distinct = List.of(first.id(), second.id(), "foreign-or-missing");
    when(repository.listOwned("alice", distinct)).thenReturn(List.of(second, first));

    assertThat(service.listOwned("alice", requested))
        .extracting(AssetView::id)
        .containsExactly(first.id(), second.id());
    verify(repository).listOwned("alice", distinct);
    verify(repository, never()).findOwned(anyString(), anyString());
    verify(storage, never()).read(anyString(), anyLong());
  }

  @Test
  void requiredMetadataIsCompleteOrderedAndImmutableOrRejectsTheWholeBatch() {
    Asset first = Asset.create("alice", "first.bin", null, new byte[] {1}, clock.instant());
    Asset second = Asset.create("alice", "second.bin", null, new byte[] {2}, clock.instant());
    List<String> distinct = List.of(first.id(), second.id());
    when(repository.listOwned("alice", distinct)).thenReturn(List.of(second, first));
    Map<String, AssetView> metadata =
        service.requireOwned("alice", List.of(first.id(), second.id(), first.id()));
    assertThat(metadata.keySet()).containsExactly(first.id(), second.id());
    assertThat(metadata.get(second.id()).fileName()).isEqualTo("second.bin");
    assertThatThrownBy(metadata::clear).isInstanceOf(UnsupportedOperationException.class);
    verify(repository).listOwned("alice", distinct);

    List<String> missing = List.of(first.id(), "unowned");
    when(repository.listOwned("alice", missing)).thenReturn(List.of(first));
    assertError(ErrorCode.NOT_FOUND, () -> service.requireOwned("alice", missing));
    verify(repository).listOwned("alice", missing);
    verifyNoMoreInteractions(repository, storage);
  }

  @Test
  void emptyOrInvalidBatchNeverMakesUnboundedMetadataQueries() {
    assertThat(service.listOwned("alice", List.of())).isEmpty();
    assertThat(service.requireOwned("alice", List.of())).isEmpty();
    assertError(
        ErrorCode.INVALID_INPUT,
        () -> service.requireOwned("alice", Collections.nCopies(101, "one-id")));
    assertError(ErrorCode.INVALID_INPUT, () -> service.requireOwned("alice", List.of(" ")));
    assertError(
        ErrorCode.INVALID_INPUT,
        () -> service.listOwned("alice", Collections.nCopies(101, "one-id")));
    assertError(ErrorCode.INVALID_INPUT, () -> service.listOwned("alice", List.of(" ")));
    verify(repository, never()).listOwned(anyString(), anyList());
  }

  @Test
  void discardUnreferencedDeletesObjectOnlyWhenMetadataRemovalSucceeds() {
    Asset stored =
        Asset.create("alice", "cover.png", "image/png", new byte[] {1, 2}, clock.instant());
    when(repository.findOwned("alice", stored.id())).thenReturn(Optional.of(stored));
    when(repository.deleteOwnedIfUnreferenced("alice", stored.id())).thenReturn(false);

    service.discardUnreferenced("alice", stored.id());
    verify(storage, never()).discardNew(anyString());

    when(repository.deleteOwnedIfUnreferenced("alice", stored.id())).thenReturn(true);
    service.discardUnreferenced("alice", stored.id());
    verify(storage).discardNew(stored.objectKey());
  }

  private void assertError(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, error -> assertThat(error.getCode()).isEqualTo(code));
  }
}
