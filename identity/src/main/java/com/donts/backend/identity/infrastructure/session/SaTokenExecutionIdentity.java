package com.donts.backend.identity.infrastructure.session;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import org.springframework.stereotype.Component;

@Component
public class SaTokenExecutionIdentity implements ExecutionIdentity {
  private static String digest(String value) {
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

  @Override
  public SessionReference capture() {
    StpUtil.checkLogin();
    String ownerId = StpUtil.getLoginIdAsString();
    String token = StpUtil.getTokenValue();
    String tokenDigest = digest(token);
    return new SessionReference(ownerId, tokenDigest);
  }

  @Override
  public boolean isActive(SessionReference reference) {
    // 官方会话索引按 owner 有界读取；撤销/到期后的 token 不再映射到可信账号。
    List<String> tokens = StpUtil.getTokenValueListByLoginId(reference.ownerId());
    return tokens.stream()
        .anyMatch(
            token -> {
              String tokenDigest = digest(token);
              if (!tokenDigest.equals(reference.digest())) {
                return false;
              }
              String ownerId = reference.ownerId();
              Object loginId = StpUtil.getLoginIdByToken(token);
              return ownerId.equals(String.valueOf(loginId));
            });
  }
}
