package com.donts.backend.blog.infrastructure.cache;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.redisson.Redisson;
import org.redisson.api.RBucket;
import org.redisson.api.RMapCache;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;

@EnabledIfSystemProperty(named = "blog.cache.test.redis.port", matches = "[0-9]+")
class RedisBlogPageCacheIntegrationTest {
  @Test
  void lateRenderOnAnotherInstanceCannotRepublishWithdrawnHtml() {
    Config config = new Config();
    config
        .useSingleServer()
        .setAddress("redis://127.0.0.1:" + System.getProperty("blog.cache.test.redis.port"));
    RedissonClient redis = Redisson.create(config);
    try {
      RedisBlogPageCache publisher = new RedisBlogPageCache(redis);
      RedisBlogPageCache reader = new RedisBlogPageCache(redis);
      String before = reader.generation();
      String path = ":/blog/site/withdrawn";
      publisher.invalidate();
      // 另一实例的旧请求在撤回提交之后才完成渲染。
      reader.put("site:" + before + path, "withdrawn");
      String current = reader.generation();
      assertThat(reader.get("site:" + current + path)).isEmpty();
      assertThat(current).isNotEqualTo(before);
      reader.put("site:" + current + path, "fresh");
      assertThat(reader.get("site:" + reader.generation() + path)).contains("fresh");
      redis.getBucket("dontskb:blog:html:generation:v1", StringCodec.INSTANCE).delete();
      assertThat(reader.get("site:" + reader.generation() + path)).isEmpty();
      publisher.invalidate();
    } finally {
      redis.shutdown();
    }
  }

  @Test
  void enforcesLruTtlUtf8LimitAndKeepsSessionNamespaceSeparate() throws InterruptedException {
    Config config = new Config();
    config
        .useSingleServer()
        .setAddress("redis://127.0.0.1:" + System.getProperty("blog.cache.test.redis.port"));
    RedissonClient redis = Redisson.create(config);
    try {
      RedisBlogPageCache cache = new RedisBlogPageCache(redis);
      RMapCache<String, String> map =
          redis.getMapCache("dontskb:blog:html:v1", StringCodec.INSTANCE);
      RBucket<String> session = redis.getBucket("satoken:test-session", StringCodec.INSTANCE);
      session.set("session-value");
      for (int i = 0; i < 20; i++) {
        cache.put("page-" + i, "html-" + i);
        Thread.sleep(2);
      }
      assertThat(cache.get("page-0")).contains("html-0");
      Thread.sleep(2);
      cache.put("page-20", "html-20");
      assertThat(cache.get("page-0")).contains("html-0");
      assertThat(cache.get("page-1")).isEmpty();
      assertThat(map.size()).isEqualTo(20);
      assertThat(map.remainTimeToLive("page-20")).isBetween(590_000L, 600_000L);
      cache.put("oversize", "汉".repeat(349526));
      assertThat(cache.get("oversize")).isEmpty();
      assertThat(map.size()).isEqualTo(20);
      assertThat(session.get()).isEqualTo("session-value");
      assertThat(map.expireEntry("page-20", Duration.ofMillis(50), Duration.ZERO)).isTrue();
      Thread.sleep(100);
      assertThat(cache.get("page-20")).isEmpty();
      map.delete();
      for (int i = 0; i < 21; i++) {
        cache.put("rebuilt-" + i, "html-" + i);
      }
      assertThat(map.size()).isLessThanOrEqualTo(20);
      assertThat(session.get()).isEqualTo("session-value");
      String beforeInvalidation = cache.generation();
      cache.invalidate();
      assertThat(cache.generation()).isNotEqualTo(beforeInvalidation);
      assertThat(map.size()).isZero();
      assertThat(session.get()).isEqualTo("session-value");
    } finally {
      redis.shutdown();
    }
  }
}
