package com.donts.backend.identity.infrastructure.session;

import cn.dev33.satoken.stp.StpUtil;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.springframework.stereotype.Component;

@Component
public class SaTokenExecutionIdentity implements ExecutionIdentity {
  @Override
  public SessionReference capture() {
    StpUtil.checkLogin();
    return new SessionReference(StpUtil.getLoginIdAsString(), digest(StpUtil.getTokenValue()));
  }

  @Override
  public boolean isActive(SessionReference reference) {
    // 官方会话索引按 owner 有界读取；撤销/到期后的 token 不再映射到可信账号。
    return StpUtil.getTokenValueListByLoginId(reference.ownerId()).stream()
        .anyMatch(
            token ->
                digest(token).equals(reference.digest())
                    && reference
                        .ownerId()
                        .equals(String.valueOf(StpUtil.getLoginIdByToken(token))));
  }

  private static String digest(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException(error);
    }
  }
}
