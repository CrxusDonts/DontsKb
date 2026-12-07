package com.donts.backend.agent.application.serviceconfig;

import static com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider.*;
import static org.junit.jupiter.api.Assertions.*;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.serviceconfig.dto.*;
import com.donts.backend.agent.application.serviceconfig.port.*;
import com.donts.backend.agent.infrastructure.model.ModelSettingsProperties;
import com.donts.backend.agent.infrastructure.sandbox.OwnerSandboxAvailability;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.agent.infrastructure.serviceconfig.ServiceCredentialCipher;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.*;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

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
  void unreadableCredentialDegradesGracefullyDuringFreezeWhileKeepingDirectReadsStrict() {
    settings.save(
        identity.capture(), "e2b", command(0, true, "secret-e2b-key", "e2b-template", false));
    settings.save(identity.capture(), "tavily", command(0, true, "secret-tavily-key", null, false));
    var boundBeforeRotation = settings.freeze("alice", "task-bound", E2B).orElseThrow();
    String e2bCiphertext = store.current("alice", E2B).orElseThrow().credential();
    String tavilyCiphertext = store.current("alice", TAVILY).orElseThrow().credential();

    // 轮换主密钥并移除旧版本：凭据存储仍就绪，但旧密文解密会抛出 DEPENDENCY_UNAVAILABLE。
    byte[] rotatedKey = new byte[32];
    Arrays.fill(rotatedKey, (byte) 7);
    keys.setKeyVersion("v2");
    keys.setMasterKeys(Map.of("v2", Base64.getEncoder().encodeToString(rotatedKey)));
    assertTrue(cipher.available());

    Logger logger = (Logger) LoggerFactory.getLogger(ToolServiceSettings.class);
    ListAppender<ILoggingEvent> logs = new ListAppender<>();
    logs.start();
    logger.addAppender(logs);
    try {
      assertTrue(settings.freeze("alice", "task-new", E2B).isEmpty());
      assertTrue(settings.freeze("alice", "task-new", TAVILY).isEmpty());
      assertTrue(store.taskVersion("alice", "task-new", E2B).isEmpty());
      assertTrue(store.taskVersion("alice", "task-new", TAVILY).isEmpty());

      // 准入链路下游 SandboxAdmissions.template 依赖 forTask，未绑定版本时应返回 null 而非 503。
      var sandboxProps = new SandboxProperties();
      sandboxProps.setStateMasterKey(Base64.getEncoder().encodeToString(rotatedKey));
      var availability = new OwnerSandboxAvailability(settings, sandboxProps);
      var admissions =
          new SandboxAdmissions(
              new StaticListableBeanFactory().getBeanProvider(AssetApi.class), availability);
      assertNull(admissions.template("alice", "task-new", ExecutionInputs.empty()));

      // 日志仅记录 provider 与稳定错误码，不泄露明文、密文或账号标识。
      assertEquals(2, logs.list.size());
      for (ILoggingEvent event : logs.list) {
        assertEquals(Level.WARN, event.getLevel());
        String msg = event.getFormattedMessage();
        assertTrue(msg.contains("dependency_unavailable"));
        assertFalse(msg.contains("secret-e2b-key"));
        assertFalse(msg.contains("secret-tavily-key"));
        assertFalse(msg.contains(e2bCiphertext));
        assertFalse(msg.contains(tavilyCiphertext));
        assertFalse(msg.contains("alice"));
      }
      assertTrue(logs.list.get(0).getFormattedMessage().contains("provider=e2b"));
      assertTrue(logs.list.get(1).getFormattedMessage().contains("provider=tavily"));
    } finally {
      logger.detachAppender(logs);
      logs.stop();
    }

    // 视图安全回报不可用，而严格方法 current/pinned/forTask 仍强制校验解密。
    assertFalse(settings.read(identity.capture(), "e2b").available());
    assertFalse(settings.read(identity.capture(), "tavily").available());
    assertCode(ErrorCode.DEPENDENCY_UNAVAILABLE, () -> settings.current("alice", E2B));
    assertCode(ErrorCode.DEPENDENCY_UNAVAILABLE, () -> settings.current("alice", TAVILY));
    assertCode(
        ErrorCode.DEPENDENCY_UNAVAILABLE,
        () -> settings.pinned("alice", E2B, boundBeforeRotation.version()));
    assertCode(
        ErrorCode.DEPENDENCY_UNAVAILABLE, () -> settings.forTask("alice", "task-bound", E2B));

    // 当另一项可选服务以新密钥重新配置后，冻结应互不影响：健康的 Tavily 正常绑定，损坏的 E2B 跳过。
    settings.save(identity.capture(), "tavily", command(1, true, "fresh-tavily-key", null, false));
    assertTrue(settings.freeze("alice", "task-mixed", E2B).isEmpty());
    var frozenTavily = settings.freeze("alice", "task-mixed", TAVILY).orElseThrow();
    assertEquals("fresh-tavily-key", frozenTavily.apiKey());
    assertEquals(
        frozenTavily.version(),
        settings.forTask("alice", "task-mixed", TAVILY).orElseThrow().version());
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
