package com.donts.backend.integration;

import org.springframework.test.context.DynamicPropertyRegistry;

/** 仅显式本次专用测试容器，不从日常连接回退。 */
final class SandboxDatabase {
  private SandboxDatabase() {}

  static <T> org.springframework.beans.factory.ObjectProvider<T> provider(Class<T> type, T value) {
    var factory = new org.springframework.beans.factory.support.StaticListableBeanFactory();
    factory.addBean("test-value", value);
    return factory.getBeanProvider(type);
  }

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) {
      throw new IllegalStateException("Missing isolated " + name);
    }
    return value;
  }

  static com.donts.backend.identity.api.ExecutionIdentity.SessionReference liveSession(String owner)
      throws Exception {
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String digest =
        java.util.HexFormat.of()
            .formatHex(
                java.security.MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    return new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(owner, digest);
  }

  static void configureDefaultModel(
      com.donts.backend.agent.application.model.ModelProviders providers,
      com.donts.backend.agent.application.model.ModelProfiles profiles,
      String owner) {
    var provider =
        PersonalModelFixture.createProvider(
            providers, owner, "https://model.example.invalid/v1", "synthetic-test-key-only");
    var created =
        profiles.create(
            owner,
            com.donts.backend.agent.application.model.dto.ModelProfileCommand.builder()
                .operationId(java.util.UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("isolated-test-model")
                .providerId(provider.id())
                .modelName("contract-only")
                .enabled(true)
                .supportsVision(true)
                .build());
    var catalog = profiles.list(owner, null, 20);
    var selection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal",
            created.id(),
            created.configurationVersionId(),
            created.revision(),
            catalog.revision());
    profiles.selectDefault(
        owner,
        new com.donts.backend.agent.application.model.dto.ModelDefaultCommand(
            java.util.UUID.randomUUID().toString(), catalog.revision(), selection));
  }

  static void configure(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_sandbox_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit sandbox TEST_DATABASE_URL required");
    }
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
    registry.add("backend.asset.endpoint", () -> required("TEST_ASSET_ENDPOINT"));
    registry.add("backend.asset.bucket", () -> "agent-sandbox-test");
    registry.add("backend.asset.region", () -> "us-east-1");
    registry.add("backend.asset.access-key", () -> required("TEST_ASSET_ACCESS_KEY"));
    registry.add("backend.asset.secret-key", () -> required("TEST_ASSET_SECRET_KEY"));
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> java.util.Base64.getEncoder().encodeToString(new byte[32]));
    String target = System.getenv("SANDBOX_TEST_SCHEMA_TARGET");
    if (target != null) {
      registry.add("spring.flyway.target", () -> target);
    }
  }
}
