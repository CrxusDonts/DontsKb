package com.donts.backend.blog.infrastructure.cache;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.util.Optional;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.redisson.api.RMapCache;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;

class RedisBlogPageCacheTest {
  @Test
  void generationIsLocalAndChangesBeforeInvalidationClearsTheCache() {
    RedissonClient redis = mock(RedissonClient.class);
    @SuppressWarnings("unchecked")
    RMapCache<String, String> map = mock(RMapCache.class);
    when(redis.<String, String>getMapCache("dontskb:blog:html:v1", StringCodec.INSTANCE))
        .thenReturn(map);
    RedisBlogPageCache cache = new RedisBlogPageCache(redis);
    String original = cache.generation();
    assertThat(cache.generation()).isEqualTo(original);
    verifyNoInteractions(redis);
    doAnswer(
            invocation -> {
              assertThat(cache.generation()).isNotEqualTo(original);
              return null;
            })
        .when(map)
        .clear();
    cache.invalidate();
    verify(map).clear();
  }

  @Test
  void initializesLazilyAndStoresOnlyPagesWithinUtf8Limit() {
    RedissonClient redis = mock(RedissonClient.class);
    @SuppressWarnings("unchecked")
    RMapCache<String, String> map = mock(RMapCache.class);
    when(redis.<String, String>getMapCache("dontskb:blog:html:v1", StringCodec.INSTANCE))
        .thenReturn(map);
    RedisBlogPageCache cache = new RedisBlogPageCache(redis);
    verifyNoInteractions(redis);
    cache.put("small", "汉".repeat(349525));
    cache.put("large", "汉".repeat(349526));
    when(map.get("small")).thenReturn("html");
    assertThat(cache.get("small")).isEqualTo(Optional.of("html"));
    assertThat(cache.get("missing")).isEmpty();
    verify(map).put("small", "汉".repeat(349525), 10, TimeUnit.MINUTES);
    verify(map, never()).put(eq("large"), anyString(), anyLong(), any());
  }
}
