package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.*;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.*;
import com.donts.backend.common.error.BusinessException;
import java.util.*;
import org.junit.jupiter.api.Test;

class ModelSettingsTest {
  @Test
  void summaryPreferenceIsVersionedAndPartOfIdempotency() {
    var request =
        new LinkedHashMap<String, Object>(
            com.donts.backend.common.json.JsonUtils.fromJson(
                com.donts.backend.common.json.JsonUtils.toJson(command(0, "synthetic")),
                Map.class));
    request.put("reasoningSummary", true);
    var input =
        com.donts.backend.common.json.JsonUtils.fromJson(
            com.donts.backend.common.json.JsonUtils.toJson(request), ModelSettingsCommand.class);
    var saved = settings.save("owner", input);
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(saved))
        .contains("\"reasoningSummary\":true");
    var pinned = store.current("owner").orElseThrow();
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(pinned))
        .contains("\"reasoningSummary\":true");
    request.put("reasoningSummary", false);
    var changed =
        com.donts.backend.common.json.JsonUtils.fromJson(
            com.donts.backend.common.json.JsonUtils.toJson(request), ModelSettingsCommand.class);
    assertThatThrownBy(() -> settings.save("owner", changed)).isInstanceOf(BusinessException.class);
    settings.save("owner", command(1, null));
    assertThat(store.find("owner", pinned.id())).contains(pinned);
  }

  final MemoryStore store = new MemoryStore();
  final ModelCredentials credentials =
      new ModelCredentials() {
        public boolean available() {
          return true;
        }

        public String encrypt(String owner, String id, String key) {
          return Base64.getEncoder()
              .encodeToString(
                  (owner + ":" + id + ":" + key).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }

        public String decrypt(String owner, String id, String cipher) {
          String raw =
              new String(
                  Base64.getDecoder().decode(cipher), java.nio.charset.StandardCharsets.UTF_8);
          assertThat(raw).startsWith(owner + ":" + id + ":");
          return raw.substring((owner + ":" + id + ":").length());
        }
      };
  final ModelDefaults defaults =
      () ->
          ModelSettingsView.builder()
              .revision(0)
              .baseUrl("https://deployment.example/v1")
              .modelName("server-model")
              .enabled(true)
              .hasApiKey(true)
              .source("deployment")
              .apiStyle("responses")
              .build();
  final ModelSettings settings = new ModelSettings(store, credentials, defaults);

  static ModelSettingsCommand command(long revision, String key) {
    return ModelSettingsCommand.builder()
        .operationId(UUID.randomUUID().toString())
        .baseRevision(revision)
        .baseUrl("https://provider.example/v1")
        .modelName("custom-model")
        .apiKey(key)
        .enabled(true)
        .build();
  }

  @Test
  void savesImmutableOwnerVersionAndNeverReturnsCredentials() {
    var first = settings.save("owner", command(0, "secret-first"));
    assertThat(first.revision()).isEqualTo(1);
    assertThat(first.apiStyle()).isEqualTo("responses");
    assertThat(first.hasApiKey()).isTrue();
    assertThat(first.toString()).doesNotContain("secret-first");
    var old = store.current("owner").orElseThrow();
    var second = settings.save("owner", command(1, null));
    assertThat(second.revision()).isEqualTo(2);
    assertThat(store.find("owner", old.id())).contains(old);
    assertThat(settings.key(store.current("owner").orElseThrow())).isEqualTo("secret-first");
    assertThat(store.find("other", old.id())).isEmpty();
    assertThat(settings.get("other").source()).isEqualTo("deployment");
  }

  @Test
  void exactOperationReplaysOriginalResultEvenAfterLaterSaveAndRejectsChangedInput() {
    var command = command(0, "secret");
    var first = settings.save("owner", command);
    settings.save("owner", command(1, "replacement"));
    assertThat(settings.save("owner", command)).isEqualTo(first);
    assertThatThrownBy(
            () -> settings.save("owner", command.toBuilder().modelName("different").build()))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> settings.save("owner", command(0, "stale")))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void blankKeyCannotReuseDeploymentSecretAndInvalidInputsNeverWrite() {
    assertThatThrownBy(() -> settings.save("owner", command(0, null)))
        .isInstanceOf(BusinessException.class);
    for (String endpoint :
        List.of(
            "http://example.org/v1",
            "https://user:secret@example.org/v1",
            "https://example.org/v1?key=secret",
            "https://example.org/v1#key",
            "https://example.org/v1\n",
            "https://example.org/v1/responses/",
            "https://example.org/v1/responses///")) {
      assertThatThrownBy(
              () ->
                  settings.save(
                      "owner", command(0, "secret").toBuilder().baseUrl(endpoint).build()))
          .isInstanceOf(BusinessException.class);
    }
    assertThatThrownBy(() -> settings.save("owner", command(0, "header\rinjection")))
        .isInstanceOf(BusinessException.class);
    assertThat(store.items).isEmpty();
    assertThat(command(0, "secret").toString()).doesNotContain("secret");
    assertThat(command(0, "secret").toBuilder().toString()).doesNotContain("secret");
  }

  @Test
  void unavailableKeyStorageIsExplicitAndCannotPersistPlaintext() {
    ModelCredentials unavailable =
        new ModelCredentials() {
          public boolean available() {
            return false;
          }

          public String encrypt(String o, String id, String key) {
            throw new AssertionError();
          }

          public String decrypt(String o, String id, String key) {
            throw new AssertionError();
          }
        };
    var without = new ModelSettings(store, unavailable, defaults);
    assertThat(without.get("owner").credentialStorageReady()).isFalse();
    assertThatThrownBy(() -> without.save("owner", command(0, "secret")))
        .isInstanceOf(BusinessException.class);
    assertThat(store.items).isEmpty();
  }

  static class MemoryStore implements ModelConfigurationStore {
    final Map<String, ModelConfiguration> items = new LinkedHashMap<>();
    final Map<String, ModelSettingsReceipt> receipts = new HashMap<>();

    public Optional<ModelConfiguration> current(String owner) {
      return items.values().stream()
          .filter(m -> m.ownerId().equals(owner))
          .max(Comparator.comparingLong(ModelConfiguration::revision));
    }

    public Optional<ModelConfiguration> find(String owner, String id) {
      return Optional.ofNullable(items.get(id)).filter(m -> m.ownerId().equals(owner));
    }

    public long lock(String owner) {
      return current(owner).map(ModelConfiguration::revision).orElse(0L);
    }

    public Optional<ModelSettingsReceipt> operation(String owner, String operation) {
      return Optional.ofNullable(receipts.get(owner + operation));
    }

    public void save(ModelConfiguration value) {
      items.put(value.id(), value);
    }

    public void record(String owner, String operation, ModelSettingsReceipt receipt) {
      receipts.put(owner + operation, receipt);
    }
  }
}
