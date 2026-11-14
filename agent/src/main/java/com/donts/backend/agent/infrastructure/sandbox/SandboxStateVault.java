package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.Cipher;
import javax.crypto.spec.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * SDK完整状态专用的AES256/GCM信封；所有错误只输出固定码。
 */
@Component
@RequiredArgsConstructor
public class SandboxStateVault {
  /**
   * 进程级CSPRNG，避免每次封装重新选择阻塞熵源。
   */
  private static final SecureRandom RANDOM = new SecureRandom();

  /**
   * 独立主密钥配置。
   */
  private final SandboxProperties properties;

  public String seal(String owner, String run, String plaintext) {
    try {
      byte[] nonce = new byte[12];
      RANDOM.nextBytes(nonce);
      Cipher cipher = cipher(Cipher.ENCRYPT_MODE, owner, run, nonce);
      byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
      byte[] envelope = new byte[nonce.length + encrypted.length];
      System.arraycopy(nonce, 0, envelope, 0, nonce.length);
      System.arraycopy(encrypted, 0, envelope, nonce.length, encrypted.length);
      return Base64.getEncoder().encodeToString(envelope);
    } catch (GeneralSecurityException | IllegalArgumentException failure) {
      throw new IllegalStateException("sandbox_state_seal_failed");
    }
  }

  public String open(String owner, String run, String envelope) {
    try {
      byte[] bytes = Base64.getDecoder().decode(envelope);
      if (bytes.length < 28 || bytes.length > 65536) {
        throw new IllegalArgumentException();
      }
      Cipher cipher = cipher(Cipher.DECRYPT_MODE, owner, run, Arrays.copyOf(bytes, 12));
      return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
    } catch (GeneralSecurityException | IllegalArgumentException failure) {
      throw new IllegalStateException("sandbox_state_open_failed");
    }
  }

  private Cipher cipher(int mode, String owner, String run, byte[] nonce)
      throws GeneralSecurityException {
    byte[] key = Base64.getDecoder().decode(properties.getStateMasterKey());
    if (key.length != 32) {
      throw new IllegalArgumentException();
    }
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
    cipher.updateAAD((owner + "\n" + run).getBytes(StandardCharsets.UTF_8));
    return cipher;
  }
}
