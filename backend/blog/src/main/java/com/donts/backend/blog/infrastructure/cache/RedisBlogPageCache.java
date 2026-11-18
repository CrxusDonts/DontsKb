package com.donts.backend.blog.infrastructure.cache;

import com.donts.backend.blog.application.cache.port.BlogPageCache;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import lombok.RequiredArgsConstructor;
import org.redisson.api.EvictionMode;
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
  private volatile String generation = UUID.randomUUID().toString();

  @Override
  public String generation() {
    return generation;
  }

  @Override
  public void invalidate() {
    generation = UUID.randomUUID().toString();
    map().clear();
  }

  @Override
  public Optional<String> get(String key) {
    return Optional.ofNullable(map().get(key));
  }

  @Override
  public void put(String key, String html) {
    if (html.getBytes(StandardCharsets.UTF_8).length <= MAX_BYTES) {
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
