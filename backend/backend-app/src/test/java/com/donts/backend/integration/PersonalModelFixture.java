package com.donts.backend.integration;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.*;
import java.util.UUID;

/** 本次隔离账号通过正常模型用例保存并确认合成配置，不使用部署默认。 */
final class PersonalModelFixture {
  private PersonalModelFixture() {}

  static void select(ModelProfiles profiles, String owner) {
    var profile =
        profiles.create(
            owner,
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("隔离模型")
                .baseUrl("https://provider.example/v1")
                .modelName("synthetic")
                .apiKey("synthetic-test-only")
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
}
