package com.donts.backend.http;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

class ModelOpenApiContractTest {
  @Test
  void optionalUnknownVisionAndSafeInFlightProjectionMatchSerializedContract() throws Exception {
    var model = new SafeModelIdentity("profile", "A", "version");
    var current = new InFlightModelRequest("request", 2, model);
    var task = TaskView.builder().inFlightModelRequest(current).build();
    Map<?, ?> json = JsonUtils.fromJson(JsonUtils.toJson(task), Map.class);
    Map<?, ?> inFlight = (Map<?, ?>) json.get("inFlightModelRequest");
    assertThat(inFlight.keySet())
        .extracting(Object::toString)
        .containsExactlyInAnyOrder("requestId", "selectionRevision", "model");
    assertThat(((Map<?, ?>) inFlight.get("model")).keySet())
        .extracting(Object::toString)
        .containsExactlyInAnyOrder("id", "name", "version");
    var profile = ModelProfileView.builder().build();
    assertThat(JsonUtils.toJson(profile)).doesNotContain("supportsVision");
    try (var source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> schemas = (Map<?, ?>) ((Map<?, ?>) api.get("components")).get("schemas");
      Map<?, ?> taskSchema = (Map<?, ?>) schemas.get("AgentTask");
      assertThat(((Map<?, ?>) taskSchema.get("properties")).keySet())
          .extracting(Object::toString)
          .contains("inFlightModelRequest");
      Map<?, ?> profileSchema = (Map<?, ?>) schemas.get("AgentModelProfile");
      assertThat((List<?>) profileSchema.get("required"))
          .extracting(Object::toString)
          .doesNotContain("supportsVision");
    }
  }
}
