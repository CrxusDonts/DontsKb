package com.donts.backend.blog.infrastructure.cache;

import com.donts.backend.blog.application.cache.port.BlogPageCache;
import com.google.common.base.Utf8;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import org.redisson.api.EvictionMode;
import org.redisson.api.RBucket;
import org.redisson.api.RMapCache;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class RedisBlogPageCache implements BlogPageCache {
  private static final int MAX_BYTES = 1024 * 1024;
  private final RedissonClient redis;
  private volatile RMapCache<String, String> initialized;
  private volatile String localGeneration = UUID.randomUUID().toString();

  @Override
  public String generation() {
    // 保留进程前缀，避免滚动发布时读到其他版本渲染的静态资源地址。
    String local = localGeneration;
    RBucket<String> shared = sharedGeneration();
    String current = shared.get();
    if (current == null) {
      // 标记可能被单独淘汰，不能复用默认值，否则旧页面会重新可见。
      String initial = UUID.randomUUID().toString();
      current = shared.setIfAbsent(initial) ? initial : shared.get();
      if (current == null) {
        throw new IllegalStateException("博客缓存版本不可用");
      }
    }
    return local + ":" + current;
  }

  @Override
  public void invalidate() {
    localGeneration = UUID.randomUUID().toString();
    try {
      // 先切换所有实例读取的版本，再清理旧页。在途请求只能回填旧版本。
      sharedGeneration().set(UUID.randomUUID().toString());
    } finally {
      map().clear();
    }
  }

  private RBucket<String> sharedGeneration() {
    return redis.getBucket("dontskb:blog:html:generation:v1", StringCodec.INSTANCE);
  }

  @Override
  public Optional<String> get(String key) {
    return Optional.ofNullable(map().get(key));
  }

  @Override
  public void put(String key, String html) {
    if (Utf8.encodedLength(html) <= MAX_BYTES) {
      RMapCache<String, String> cache = map();
      cache.setMaxSize(20, EvictionMode.LRU);
      cache.put(key, html, 10, TimeUnit.MINUTES);
    }
  }

  private RMapCache<String, String> map() {
    RMapCache<String, String> current = initialized;
    if (current == null) {
      synchronized (this) {
        current = initialized;
        if (current == null) {
          current = redis.getMapCache("dontskb:blog:html:v1", StringCodec.INSTANCE);
          current.setMaxSize(20, EvictionMode.LRU);
          initialized = current;
        }
      }
    }
    return current;
  }
}
