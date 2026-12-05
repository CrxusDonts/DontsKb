package com.donts.backend.agent.infrastructure.engine;

import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.ModelVersions;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import io.agentscope.core.model.Model;
import java.util.Optional;

/** 官方传输测试显式绑定账号内的合成个人配置，不读取部署配置。 */
final class ModelTestFactory {
  private ModelTestFactory() {}

  static AgentModelFactory factory(String endpoint) {
    return factory(
        ModelConfiguration.builder()
            .apiStyle("responses")
            .id("fixture-version")
            .ownerId("owner")
            .revision(1)
            .baseUrl(endpoint)
            .modelName("synthetic-model")
            .enabled(true)
            .credential("synthetic-cipher")
            .build(),
        "synthetic-secret");
  }

  static AgentModelFactory factory(ModelConfiguration configuration, String key) {
    var versions = mock(ModelVersions.class);
    when(versions.pinned(configuration.ownerId(), configuration.id()))
        .thenReturn(Optional.of(configuration));
    when(versions.key(configuration)).thenReturn(key);
    return new AgentModelFactory(versions, owner -> java.util.Optional.empty());
  }

  static Model create(AgentModelFactory factory) {
    return create(factory, null);
  }

  static Model create(AgentModelFactory factory, RunInput input) {
    String owner = input == null || input.lease() == null ? "owner" : input.lease().ownerId();
    String version =
        input == null || input.modelVersion() == null ? "fixture-version" : input.modelVersion();
    ModelExecutionOptions options =
        input == null || input.policy() == null
            ? ModelExecutionOptions.defaults()
            : input.policy().initialOptions();
    return factory.createBound(
        ModelRequestBinding.builder()
            .ownerId(owner)
            .model(new ModelView("fixture-profile", "Fixture", version, true, "responses"))
            .options(options)
            .build());
  }
}
