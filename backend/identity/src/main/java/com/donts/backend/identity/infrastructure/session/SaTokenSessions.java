package com.donts.backend.identity.infrastructure.session;

import cn.dev33.satoken.context.SaHolder;
import cn.dev33.satoken.context.SaTokenContext;
import cn.dev33.satoken.context.model.SaStorage;
import cn.dev33.satoken.exception.SaTokenException;
import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.application.port.SessionGateway;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.redisson.client.RedisException;
import org.springframework.stereotype.Component;

@Component
public class SaTokenSessions implements SessionGateway, CurrentActor {
  /**
   * 单次 HTTP 请求域内已验证身份的 SaStorage 属性键；仅存活于当前请求，不跨请求缓存鉴权结果。
   */
  private static final String REQUEST_VERIFIED_ACTOR_KEY =
      SaTokenSessions.class.getName() + ".verifiedActor";

  @Override
  public String login(String userId) {
    clearCurrentRequestCache();
    StpUtil.login(userId);
    return StpUtil.getTokenValue();
  }

  @Override
  public String currentUserId() {
    SaStorage storage = currentStorage();
    if (storage == null || StpUtil.isSwitch()) {
      return StpUtil.getLoginIdAsString();
    }
    String token = StpUtil.getTokenValue();
    if (token != null && !token.isBlank()) {
      Object cached = storage.get(REQUEST_VERIFIED_ACTOR_KEY);
      if (cached instanceof VerifiedActor actor && token.equals(actor.token())) {
        return actor.userId();
      }
    }
    String userId = StpUtil.getLoginIdAsString();
    String activeToken = token != null && !token.isBlank() ? token : StpUtil.getTokenValue();
    if (activeToken != null && !activeToken.isBlank()) {
      storage.set(
          REQUEST_VERIFIED_ACTOR_KEY, new VerifiedActor(activeToken, userId, sha256(activeToken)));
    }
    return userId;
  }

  @Override
  public String requireUserId() {
    return currentUserId();
  }

  @Override
  public long remainingSeconds() {
    return StpUtil.getTokenTimeout();
  }

  @Override
  public String currentDeviceId() {
    currentUserId();
    return SaTokenDeviceTypes.extractDeviceId(StpUtil.getLoginDeviceType());
  }

  @Override
  public boolean renewCurrent(long timeoutSeconds) {
    String token = StpUtil.getTokenValue();
    if (token == null || token.isBlank()) {
      return false;
    }
    try {
      if (StpUtil.getLoginIdByToken(token) == null) {
        clearCurrentRequestCache();
        return false;
      }
      StpUtil.renewTimeout(timeoutSeconds);
      return true;
    } catch (SaTokenException staleOrTransient) {
      RedisException redis = findRedisCause(staleOrTransient);
      if (redis != null) {
        throw redis;
      }
      // 并发登出或设备撤销先移除了终端信息时视为未续期，避免返回 HTTP 500。
      clearCurrentRequestCache();
      return false;
    }
  }

  private static RedisException findRedisCause(Throwable error) {
    Throwable cursor = error;
    while (cursor != null) {
      if (cursor instanceof RedisException redis) {
        return redis;
      }
      cursor = cursor.getCause();
    }
    return null;
  }

  @Override
  public String currentTokenDigest() {
    SaStorage storage = currentStorage();
    if (storage == null) {
      return null;
    }
    String token = StpUtil.getTokenValue();
    if (token == null || token.isBlank()) {
      return null;
    }
    Object cached = storage.get(REQUEST_VERIFIED_ACTOR_KEY);
    if (cached instanceof VerifiedActor actor && token.equals(actor.token())) {
      return actor.tokenDigest();
    }
    return sha256(token);
  }

  @Override
  public void clearCurrentRequestCache() {
    SaStorage storage = currentStorage();
    if (storage != null) {
      storage.delete(REQUEST_VERIFIED_ACTOR_KEY);
    }
  }

  @Override
  public void logout() {
    try {
      StpUtil.checkLogin();
      StpUtil.logout();
    } finally {
      clearCurrentRequestCache();
    }
  }

  SessionReference captureCurrentReference() {
    String ownerId = currentUserId();
    SaStorage storage = currentStorage();
    if (storage != null) {
      Object cached = storage.get(REQUEST_VERIFIED_ACTOR_KEY);
      if (cached instanceof VerifiedActor actor && ownerId.equals(actor.userId())) {
        return new SessionReference(actor.userId(), actor.tokenDigest());
      }
    }
    String token = StpUtil.getTokenValue();
    return new SessionReference(ownerId, sha256(token));
  }

  static String sha256(String value) {
    try {
      HexFormat hex = HexFormat.of();
      MessageDigest hasher = MessageDigest.getInstance("SHA-256");
      byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
      byte[] digest = hasher.digest(bytes);
      return hex.formatHex(digest);
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }

  private static SaStorage currentStorage() {
    SaTokenContext context = SaHolder.getContext();
    if (context == null || !context.isValid()) {
      return null;
    }
    return context.getStorage();
  }

  private record VerifiedActor(String token, String userId, String tokenDigest) {}
}
