package com.donts.backend.identity.infrastructure.session;

import cn.dev33.satoken.context.SaHolder;
import cn.dev33.satoken.context.SaTokenContext;
import cn.dev33.satoken.context.model.SaStorage;
import cn.dev33.satoken.exception.SaTokenException;
import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.application.port.SessionGateway;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;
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
    if (StringUtils.isNotBlank(token)) {
      Object cached = storage.get(REQUEST_VERIFIED_ACTOR_KEY);
      if (cached instanceof VerifiedActor actor && token.equals(actor.token())) {
        return actor.userId();
      }
    }
    String userId = StpUtil.getLoginIdAsString();
    String activeToken = StringUtils.isNotBlank(token) ? token : StpUtil.getTokenValue();
    if (StringUtils.isNotBlank(activeToken)) {
      storage.set(
          REQUEST_VERIFIED_ACTOR_KEY,
          new VerifiedActor(activeToken, userId, DigestUtils.sha256Hex(activeToken)));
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
    if (StringUtils.isBlank(token)) {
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
      RedisException redis = ExceptionUtils.throwableOfType(staleOrTransient, RedisException.class);
      if (redis != null) {
        throw redis;
      }
      // 并发登出或设备撤销先移除了终端信息时视为未续期，避免返回 HTTP 500。
      clearCurrentRequestCache();
      return false;
    }
  }

  @Override
  public String currentTokenDigest() {
    SaStorage storage = currentStorage();
    if (storage == null) {
      return null;
    }
    String token = StpUtil.getTokenValue();
    if (StringUtils.isBlank(token)) {
      return null;
    }
    Object cached = storage.get(REQUEST_VERIFIED_ACTOR_KEY);
    if (cached instanceof VerifiedActor actor && token.equals(actor.token())) {
      return actor.tokenDigest();
    }
    return DigestUtils.sha256Hex(token);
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
    return new SessionReference(ownerId, DigestUtils.sha256Hex(token));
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
