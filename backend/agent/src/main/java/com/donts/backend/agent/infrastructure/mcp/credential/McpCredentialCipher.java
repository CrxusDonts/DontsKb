package com.donts.backend.agent.infrastructure.mcp.credential;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import lombok.RequiredArgsConstructor;

/**
 * 独立、带版本、owner/connection AAD绑定的AES-256-GCM；不得回显明文。
 */
@RequiredArgsConstructor
public final class McpCredentialCipher {
  /**
   * 按版本登记的服务端主密钥，属于敏感配置，不得输出。
   */
  private final Map<String, String> masterKeys;

  /**
   * 新凭据加密所用的主密钥版本。
   */
  private final String currentVersion;

  public String encrypt(String owner, String connection, String plain) {
    // 1. 空凭据保持未配置语义，拒绝过大或含换行的凭据，避免请求头注入。
    if (plain == null || plain.isEmpty()) {
      return null;
    }
    if (plain.length() > 4096 || plain.contains("\r") || plain.contains("\n")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      // 2. 每次加密使用新nonce；版本、owner和connection一并绑定到认证附加数据。
      byte[] nonce = new byte[12];
      new SecureRandom().nextBytes(nonce);
      Cipher cipher = cipher(Cipher.ENCRYPT_MODE, owner, connection, currentVersion, nonce);
      return currentVersion
          + ":"
          + Base64.getEncoder().encodeToString(nonce)
          + ":"
          + Base64.getEncoder()
              .encodeToString(cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException | IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  public String fingerprint(String owner, String payload) {
    try {
      byte[] bytes = Base64.getDecoder().decode(masterKeys.get(currentVersion));
      if (bytes.length != 32) {
        throw new IllegalArgumentException();
      }
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(bytes, "HmacSHA256"));
      return HexFormat.of()
          .formatHex(
              mac.doFinal(
                  ("mcp-create:" + owner + ":" + payload).getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException
        | IllegalArgumentException
        | NullPointerException unavailable) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  public String decrypt(String owner, String connection, String encoded) {
    if (encoded == null) {
      return null;
    }
    try {
      // 按密文自身版本读取主密钥，并验证同一owner/connection的认证绑定。
      String[] parts = encoded.split(":", -1);
      if (parts.length != 3) {
        throw new IllegalArgumentException();
      }
      return new String(
          cipher(
                  Cipher.DECRYPT_MODE,
                  owner,
                  connection,
                  parts[0],
                  Base64.getDecoder().decode(parts[1]))
              .doFinal(Base64.getDecoder().decode(parts[2])),
          StandardCharsets.UTF_8);
    } catch (GeneralSecurityException | IllegalArgumentException e) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
  }

  private Cipher cipher(int mode, String owner, String connection, String version, byte[] nonce)
      throws GeneralSecurityException {
    // 只接受已登记的AES-256主密钥与GCM nonce；不提供降级算法或默认密钥。
    String key = masterKeys.get(version);
    if (key == null || !version.matches("[a-zA-Z0-9_-]{1,20}") || nonce.length != 12) {
      throw new IllegalArgumentException();
    }
    byte[] bytes = Base64.getDecoder().decode(key);
    if (bytes.length != 32) {
      throw new IllegalArgumentException();
    }
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(mode, new SecretKeySpec(bytes, "AES"), new GCMParameterSpec(128, nonce));
    c.updateAAD((version + ":" + owner + ":" + connection).getBytes(StandardCharsets.UTF_8));
    return c;
  }
}
