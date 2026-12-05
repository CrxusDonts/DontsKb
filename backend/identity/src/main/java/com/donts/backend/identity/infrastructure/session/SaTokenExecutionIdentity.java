package com.donts.backend.identity.infrastructure.session;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class SaTokenExecutionIdentity implements ExecutionIdentity {
  /**
   * 复用单次请求内已校验身份与令牌摘要，避免重复读取 Redis。
   */
  private final SaTokenSessions sessions;

  @Override
  public SessionReference capture() {
    return sessions.captureCurrentReference();
  }

  @Override
  public boolean isActive(SessionReference reference) {
    // 官方会话索引按 owner 有界读取；撤销/到期后的 token 不再映射到可信账号。
    List<String> tokens = StpUtil.getTokenValueListByLoginId(reference.ownerId());
    return tokens.stream()
        .anyMatch(
            token -> {
              String tokenDigest = DigestUtils.sha256Hex(token);
              if (!tokenDigest.equals(reference.digest())) {
                return false;
              }
              String ownerId = reference.ownerId();
              Object loginId = StpUtil.getLoginIdByToken(token);
              return ownerId.equals(String.valueOf(loginId));
            });
  }
}
