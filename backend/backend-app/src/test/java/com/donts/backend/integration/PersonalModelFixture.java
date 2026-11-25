package com.donts.backend.integration;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.*;
import java.util.UUID;

/** 本次隔离账号通过正常模型用例保存并确认合成配置，不使用部署默认。 */
final class PersonalModelFixture {
  private PersonalModelFixture() {}

  static void select(
      com.donts.backend.agent.application.model.ModelProviders providers,
      ModelProfiles profiles,
      String owner) {
    var provider =
        createProvider(providers, owner, "https://provider.example/v1", "synthetic-test-only");
    var profile =
        profiles.create(
            owner,
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("隔离模型")
                .providerId(provider.id())
                .modelName("synthetic")
                .enabled(true)
                .build());
    long revision = profiles.list(owner, null, 1).revision();
    profiles.selectDefault(
        owner,
        new ModelDefaultCommand(
            UUID.randomUUID().toString(),
            revision,
            new ModelSelection(
                "personal",
                profile.id(),
                profile.configurationVersionId(),
                profile.revision(),
                revision)));
  }

  static ModelProviderView createProvider(
      com.donts.backend.agent.application.model.ModelProviders providers,
      String owner,
      String url,
      String key) {
    try {
      return providers.create(
          SandboxDatabase.liveSession(owner),
          ModelProviderCommand.builder()
              .operationId(UUID.randomUUID().toString())
              .baseRevision(0L)
              .name("测试服务商")
              .apiStyle("responses")
              .baseUrl(url)
              .apiKey(key)
              .useProxy(false)
              .build());
    } catch (Exception failure) {
      throw new IllegalStateException(failure);
    }
  }
}
