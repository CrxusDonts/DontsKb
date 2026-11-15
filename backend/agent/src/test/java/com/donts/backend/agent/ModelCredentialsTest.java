package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.model.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class ModelCredentialsTest {
  @Test
  void realAesCipherUsesIndependentMasterKeyAndBindsOwnerAndVersion() {
    var properties = new ModelSettingsProperties();
    assertThat(new ModelCredentialCipher(properties).available()).isFalse();
    properties.setMasterKeys(Map.of("v1", Base64.getEncoder().encodeToString(new byte[32])));
    var cipher = new ModelCredentialCipher(properties);
    assertThat(cipher.available()).isTrue();
    String first = cipher.encrypt("owner", "version", "synthetic-private-key");
    assertThat(first).doesNotContain("synthetic-private-key");
    assertThat(cipher.encrypt("owner", "version", "synthetic-private-key")).isNotEqualTo(first);
    assertThat(cipher.decrypt("owner", "version", first)).isEqualTo("synthetic-private-key");
    assertThatThrownBy(() -> cipher.decrypt("other", "version", first))
        .isInstanceOf(RuntimeException.class);
    assertThatThrownBy(() -> cipher.decrypt("owner", "other-version", first))
        .isInstanceOf(RuntimeException.class);
    assertThat(cipher.toString()).doesNotContain(properties.getMasterKeys().get("v1"));
  }
}
