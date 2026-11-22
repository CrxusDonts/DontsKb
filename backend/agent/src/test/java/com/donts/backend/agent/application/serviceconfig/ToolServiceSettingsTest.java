package com.donts.backend.agent.application.serviceconfig;

import static com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider.*;
import static org.junit.jupiter.api.Assertions.*;

import com.donts.backend.agent.application.serviceconfig.dto.*;
import com.donts.backend.agent.application.serviceconfig.port.*;
import com.donts.backend.agent.infrastructure.model.ModelSettingsProperties;
import com.donts.backend.agent.infrastructure.serviceconfig.ServiceCredentialCipher;
import com.donts.backend.common.error.*;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.*;
import org.junit.jupiter.api.Test;

class ToolServiceSettingsTest {
  private final MemoryStore store = new MemoryStore();
  private final ModelSettingsProperties keys = keys();
  private final ServiceCredentialCipher cipher = new ServiceCredentialCipher(keys);
  private final ExecutionIdentity identity =
      new ExecutionIdentity() {
        public SessionReference capture() {
          return new SessionReference("alice", "live");
        }

        public boolean isActive(SessionReference session) {
          return session.digest().equals("live");
        }
      };
  private final ToolServiceSettings settings =
      new ToolServiceSettings(
          store,
          cipher,
          identity,
          new com.donts.backend.agent.infrastructure.serviceconfig.McpOutboundProxyEndpointPolicy(
              new com.donts.backend.agent.infrastructure.skill.AgentSkillProperties()));

  @Test
  void emptyAndRevokedSessionsDoNotExposeConnections() {
    var empty = settings.read(identity.capture(), "tavily");
    assertEquals(0, empty.revision());
    assertFalse(empty.enabled());
    assertFalse(empty.credentialConfigured());
    assertTrue(settings.current("alice", TAVILY).isEmpty());
    assertCode(
        ErrorCode.UNAUTHENTICATED,
        () -> settings.read(new ExecutionIdentity.SessionReference("alice", "revoked"), "tavily"));
  }

  @Test
  void credentialsAreEncryptedOwnerBoundAndNeverReturned() {
    var command = command(0, true, "test-secret", null, false);
    var result = settings.save(identity.capture(), "tavily", command);
    assertTrue(result.available());
    var version = store.current("alice", TAVILY).orElseThrow();
    assertFalse(version.credential().contains("test-secret"));
    assertEquals("test-secret", settings.current("alice", TAVILY).orElseThrow().apiKey());
    assertTrue(settings.current("bob", TAVILY).isEmpty());
    assertCode(ErrorCode.NOT_FOUND, () -> settings.pinned("bob", TAVILY, version.id()));
    assertFalse(command.toString().contains("test-secret"));
    assertFalse(
        ToolServiceSettingsCommand.builder()
            .apiKey("test-secret")
            .toString()
            .contains("test-secret"));
    assertFalse(settings.current("alice", TAVILY).orElseThrow().toString().contains("test-secret"));
  }

  @Test
  void retainsAndExplicitlyClearsKeyWithRevisionAndReplaySafety() {
    var first = command(0, true, "test-secret", null, false);
    var original = settings.save(identity.capture(), "tavily", first);
    settings.save(identity.capture(), "tavily", command(1, false, null, null, false));
    assertEquals(original, settings.save(identity.capture(), "tavily", first));
    var changed =
        ToolServiceSettingsCommand.builder()
            .operationId(first.operationId())
            .baseRevision(0)
            .enabled(false)
            .apiKey("different")
            .build();
    assertCode(
        ErrorCode.OPERATION_CONFLICT, () -> settings.save(identity.capture(), "tavily", changed));
    assertCode(
        ErrorCode.REVISION_CONFLICT,
        () -> settings.save(identity.capture(), "tavily", command(0, false, null, null, false)));
    assertEquals(
        "test-secret",
        settings
            .forCleanup("alice", TAVILY, store.current("alice", TAVILY).orElseThrow().id())
            .apiKey());
    var cleared = settings.save(identity.capture(), "tavily", command(2, false, null, null, true));
    assertFalse(cleared.credentialConfigured());
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> settings.save(identity.capture(), "tavily", command(3, true, null, null, false)));
    assertEquals(3, store.current("alice", TAVILY).orElseThrow().revision());
  }

  @Test
  void freezesVersionsAndDisableStopsCallsButAllowsCleanup() {
    settings.save(identity.capture(), "e2b", command(0, true, "old-key", "old-template", false));
    var frozen = settings.freeze("alice", "task", E2B).orElseThrow();
    settings.save(identity.capture(), "e2b", command(1, true, "new-key", "new-template", false));
    assertEquals("old-key", settings.freeze("alice", "task", E2B).orElseThrow().apiKey());
    assertEquals("old-template", settings.forTask("alice", "task", E2B).orElseThrow().templateId());
    assertEquals("new-key", settings.freeze("alice", "new-task", E2B).orElseThrow().apiKey());
    settings.save(identity.capture(), "e2b", command(2, false, null, "new-template", false));
    assertTrue(settings.forTask("alice", "task", E2B).isEmpty());
    assertCode(
        ErrorCode.DEPENDENCY_UNAVAILABLE, () -> settings.pinned("alice", E2B, frozen.version()));
    assertEquals("old-key", settings.forCleanup("alice", E2B, frozen.version()).apiKey());
  }

  @Test
  void validatesKeysTemplateAndUnavailableMasterBeforeWriting() {
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> settings.save(identity.capture(), "e2b", command(0, true, "key", null, false)));
    assertCode(
        ErrorCode.INVALID_INPUT,
        () ->
            settings.save(
                identity.capture(), "tavily", command(0, true, "key", "template", false)));
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> settings.save(identity.capture(), "tavily", command(0, true, "a\nb", null, false)));
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> settings.save(identity.capture(), "tavily", command(0, false, "key", null, true)));
    assertTrue(store.current("alice", TAVILY).isEmpty());
    keys.setMasterKeys(Map.of());
    assertFalse(settings.read(identity.capture(), "tavily").credentialStorageReady());
    assertCode(
        ErrorCode.DEPENDENCY_UNAVAILABLE,
        () -> settings.save(identity.capture(), "tavily", command(0, true, "key", null, false)));
  }

  @Test
  void missingMasterMakesCapabilitiesUnavailableWithoutBreakingOrdinaryTasks() {
    settings.save(identity.capture(), "tavily", command(0, true, "private-key", null, false));
    keys.setMasterKeys(Map.of());
    assertFalse(settings.read(identity.capture(), "tavily").available());
    assertTrue(settings.current("alice", TAVILY).isEmpty());
  }

  @Test
  void outboundProxyValidatesEndpointUrlStripsTrailingSlashAndRejectsForbiddenFields() {
    var loopbackProperties =
        new com.donts.backend.agent.infrastructure.skill.AgentSkillProperties();
    loopbackProperties.setAllowLoopbackHttp(true);
    var localAllowed =
        new ToolServiceSettings(
            store,
            cipher,
            identity,
            new com.donts.backend.agent.infrastructure.serviceconfig.McpOutboundProxyEndpointPolicy(
                loopbackProperties));

    var proxySaved =
        localAllowed.save(
            identity.capture(),
            "outbound_proxy",
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0)
                .enabled(true)
                .apiKey("proxy-bearer-token")
                .endpointUrl("https://proxy.example.com/v1///")
                .clearCredential(false)
                .build());
    assertEquals("outbound_proxy", proxySaved.provider());
    assertTrue(proxySaved.enabled());
    assertTrue(proxySaved.available());
    assertEquals("https://proxy.example.com/v1", proxySaved.endpointUrl());
    var connection = localAllowed.current("alice", OUTBOUND_PROXY).orElseThrow();
    assertEquals("https://proxy.example.com/v1", connection.endpointUrl());
    assertEquals("proxy-bearer-token", connection.apiKey());

    var loopbackSaved =
        localAllowed.save(
            identity.capture(),
            "outbound_proxy",
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(1)
                .enabled(true)
                .endpointUrl("http://127.0.0.1:8787/")
                .clearCredential(false)
                .build());
    assertEquals("http://127.0.0.1:8787", loopbackSaved.endpointUrl());

    // 禁用或未传 endpointUrl / credential 时拒绝启用；禁止混用 templateId 与 allowInternet；其他 provider 禁止
    // endpointUrl。
    for (var bad :
        List.of(
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .endpointUrl("https://user:pass@proxy.example.com")
                .build(),
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .endpointUrl("https://proxy.example.com?q=1")
                .build(),
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .endpointUrl("https://proxy.example.com#frag")
                .build(),
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .endpointUrl("https://10.0.0.8")
                .build(),
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .templateId("tpl")
                .endpointUrl("https://proxy.example.com")
                .build(),
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .allowInternet(true)
                .endpointUrl("https://proxy.example.com")
                .build(),
            ToolServiceSettingsCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(2)
                .enabled(true)
                .endpointUrl(null)
                .build())) {
      assertCode(
          ErrorCode.INVALID_INPUT,
          () -> localAllowed.save(identity.capture(), "outbound_proxy", bad));
    }

    assertCode(
        ErrorCode.INVALID_INPUT,
        () ->
            localAllowed.save(
                identity.capture(),
                "tavily",
                ToolServiceSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(0)
                    .enabled(true)
                    .apiKey("tavily-key")
                    .endpointUrl("https://proxy.example.com")
                    .build()));
    assertThrows(
        NullPointerException.class, () -> new ToolServiceSettings(store, cipher, identity, null));
    for (String unsafeUrl :
        List.of(
            "https://100.64.0.1",
            "https://198.18.0.1",
            "https://metadata.internal",
            "https://1.0.0.127.in-addr.arpa",
            "https://bad.invalid",
            "https://[3ffe::1]",
            "https://[3fff::1]")) {
      assertCode(
          ErrorCode.INVALID_INPUT,
          () ->
              settings.save(
                  identity.capture(),
                  "outbound_proxy",
                  ToolServiceSettingsCommand.builder()
                      .operationId(UUID.randomUUID().toString())
                      .baseRevision(2)
                      .enabled(true)
                      .endpointUrl(unsafeUrl)
                      .build()));
    }
    assertCode(
        ErrorCode.INVALID_INPUT,
        () ->
            settings.save(
                identity.capture(),
                "outbound_proxy",
                ToolServiceSettingsCommand.builder()
                    .operationId(UUID.randomUUID().toString())
                    .baseRevision(2)
                    .enabled(true)
                    .endpointUrl("http://127.0.0.1:8787")
                    .build()));
  }

  private static ToolServiceSettingsCommand command(
      long revision, boolean enabled, String key, String template, boolean clear) {
    return ToolServiceSettingsCommand.builder()
        .operationId(UUID.randomUUID().toString())
        .baseRevision(revision)
        .enabled(enabled)
        .apiKey(key)
        .templateId(template)
        .clearCredential(clear)
        .build();
  }

  private static ModelSettingsProperties keys() {
    var properties = new ModelSettingsProperties();
    properties.setMasterKeys(Map.of("v1", Base64.getEncoder().encodeToString(new byte[32])));
    return properties;
  }

  private static void assertCode(ErrorCode code, org.junit.jupiter.api.function.Executable action) {
    assertEquals(code, assertThrows(BusinessException.class, action).getCode());
  }

  private static class MemoryStore implements ToolServiceSettingsStore {
    final Map<String, ToolServiceVersion> versions = new HashMap<>();
    final Map<String, String> heads = new HashMap<>(), tasks = new HashMap<>();
    final Map<String, ToolServiceReceipt> operations = new HashMap<>();

    private String key(String owner, ToolServiceProvider provider) {
      return owner + ":" + provider.getCode();
    }

    public long lock(String owner, ToolServiceProvider provider) {
      return current(owner, provider).map(ToolServiceVersion::revision).orElse(0L);
    }

    public Optional<ToolServiceVersion> current(String owner, ToolServiceProvider provider) {
      return Optional.ofNullable(heads.get(key(owner, provider))).map(versions::get);
    }

    public Optional<ToolServiceVersion> version(
        String owner, ToolServiceProvider provider, String id) {
      return Optional.ofNullable(versions.get(id))
          .filter(v -> v.ownerId().equals(owner) && v.provider().equals(provider.getCode()));
    }

    public Optional<ToolServiceReceipt> operation(
        String owner, ToolServiceProvider provider, String operation) {
      return Optional.ofNullable(operations.get(key(owner, provider) + operation));
    }

    public void save(ToolServiceVersion version, long base) {
      versions.put(version.id(), version);
      heads.put(version.ownerId() + ":" + version.provider(), version.id());
    }

    public void record(
        String owner, ToolServiceProvider provider, String op, ToolServiceReceipt receipt) {
      operations.put(key(owner, provider) + op, receipt);
    }

    public Optional<String> taskVersion(String owner, String task, ToolServiceProvider provider) {
      return Optional.ofNullable(tasks.get(key(owner, provider) + task));
    }

    public void bind(String owner, String task, ToolServiceProvider provider, String version) {
      tasks.putIfAbsent(key(owner, provider) + task, version);
    }
  }
}
