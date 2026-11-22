package com.donts.backend.agent.infrastructure.skill;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.skill.SkillBundleArchive;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class AssetSkillBundleStoreTest {
  @Test
  void cachesDefensivelyEvictsLruVerifiesSha256AndHandlesMissingAssetApi() {
    StaticListableBeanFactory emptyFactory = new StaticListableBeanFactory();
    AssetSkillBundleStore unavailableStore =
        new AssetSkillBundleStore(emptyFactory.getBeanProvider(AssetApi.class));
    assertThatThrownBy(() -> unavailableStore.upload("alice", new byte[] {1, 2, 3}))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThatThrownBy(() -> unavailableStore.read("alice", "a1", "a".repeat(64)))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThat(unavailableStore.presignRead("alice", "a1", Duration.ofSeconds(60))).isEmpty();
    assertThatCode(() -> unavailableStore.discardUnreferenced("alice", "a1"))
        .doesNotThrowAnyException();

    AssetApi assetApi = mock(AssetApi.class);
    StaticListableBeanFactory beanFactory = new StaticListableBeanFactory();
    beanFactory.addBean("assetApi", assetApi);
    AssetSkillBundleStore store =
        new AssetSkillBundleStore(beanFactory.getBeanProvider(AssetApi.class), 16L, 2);

    byte[] b1 = {1, 2, 3, 4, 5, 6};
    byte[] b2 = {7, 8, 9, 10, 11, 12};
    byte[] b3 = {13, 14, 15, 16, 17, 18};
    String s1 = ContentDigests.sha256(b1);
    String s2 = ContentDigests.sha256(b2);
    String s3 = ContentDigests.sha256(b3);

    when(assetApi.upload(
            "alice", SkillBundleArchive.BUNDLE_FILE_NAME, SkillBundleArchive.BUNDLE_MEDIA_TYPE, b1))
        .thenReturn(
            new AssetApi.AssetView("id-1", "bundle.zip", "application/zip", 6L, s1, Instant.EPOCH));
    when(assetApi.upload(
            "alice", SkillBundleArchive.BUNDLE_FILE_NAME, SkillBundleArchive.BUNDLE_MEDIA_TYPE, b2))
        .thenReturn(
            new AssetApi.AssetView("id-2", "bundle.zip", "application/zip", 6L, s2, Instant.EPOCH));
    when(assetApi.upload(
            "alice", SkillBundleArchive.BUNDLE_FILE_NAME, SkillBundleArchive.BUNDLE_MEDIA_TYPE, b3))
        .thenReturn(
            new AssetApi.AssetView("id-3", "bundle.zip", "application/zip", 6L, s3, Instant.EPOCH));

    SkillBundleStore.StoredBundle sb1 = store.upload("alice", b1);
    assertThat(sb1.assetId()).isEqualTo("id-1");
    assertThat(sb1.size()).isEqualTo(6);

    // 缓存命中且防御复制，外部改写返回数组不影响缓存值
    byte[] cached1 = store.read("alice", "id-1", s1);
    assertThat(cached1).containsExactly(b1);
    cached1[0] = 99;
    assertThat(store.read("alice", "id-1", s1)).containsExactly(b1);
    verify(assetApi, never()).read(anyString(), anyString());

    // 插入 id-2（总计 12 <= 16），再读取 id-1 刷新访问序，再插入 id-3（18 > 16），应淘汰最久未用的 id-2
    store.upload("alice", b2);
    store.read("alice", "id-1", s1);
    store.upload("alice", b3);

    assertThat(store.read("alice", "id-1", s1)).containsExactly(b1);
    assertThat(store.read("alice", "id-3", s3)).containsExactly(b3);
    verify(assetApi, never()).read("alice", "id-1");
    verify(assetApi, never()).read("alice", "id-3");

    when(assetApi.read("alice", "id-2"))
        .thenReturn(
            new AssetApi.AssetDownload(
                new AssetApi.AssetView(
                    "id-2", "bundle.zip", "application/zip", 6L, s2, Instant.EPOCH),
                b2));
    assertThat(store.read("alice", "id-2", s2)).containsExactly(b2);
    verify(assetApi, times(1)).read("alice", "id-2");

    // SHA-256 校验失败拒绝返回并抛出 INTERNAL_ERROR
    when(assetApi.read("alice", "corrupt"))
        .thenReturn(
            new AssetApi.AssetDownload(
                new AssetApi.AssetView(
                    "corrupt", "bundle.zip", "application/zip", 6L, s2, Instant.EPOCH),
                b1));
    assertThatThrownBy(() -> store.read("alice", "corrupt", s2))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INTERNAL_ERROR));

    // presignRead 委托给 AssetApi
    AssetApi.PresignedDownload presigned =
        new AssetApi.PresignedDownload(
            URI.create("https://r2.example.test/id-1?sig=1"),
            6L,
            s1,
            Instant.EPOCH.plusSeconds(60));
    when(assetApi.presignRead("alice", "id-1", Duration.ofSeconds(60)))
        .thenReturn(Optional.of(presigned));
    assertThat(store.presignRead("alice", "id-1", Duration.ofSeconds(60))).contains(presigned);

    // discardUnreferenced 清除缓存并捕获底层异常
    doThrow(new RuntimeException("s3 transient"))
        .when(assetApi)
        .discardUnreferenced("alice", "id-1");
    assertThatCode(() -> store.discardUnreferenced("alice", "id-1")).doesNotThrowAnyException();
    when(assetApi.read("alice", "id-1"))
        .thenReturn(
            new AssetApi.AssetDownload(
                new AssetApi.AssetView(
                    "id-1", "bundle.zip", "application/zip", 6L, s1, Instant.EPOCH),
                b1));
    store.read("alice", "id-1", s1);
    verify(assetApi, times(1)).read("alice", "id-1");
  }
}
