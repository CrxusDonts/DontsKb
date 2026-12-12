package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.model.ToolSchema;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ModelToolCatalogTest {
  @Test
  void equivalentRegistriesProduceTheSameWireOrderWithoutChangingArgumentsOrAlternatives() {
    var fields = new LinkedHashMap<String, Object>();
    fields.put("type", "string");
    fields.put("enum", List.of("z", "a"));
    var original = sample("z", fields);
    var other = sample("a", Map.of());
    var reversed = sample("z", fields.reversed());
    var first = ModelToolCatalog.schemas(List.of(original, other));
    var second = ModelToolCatalog.schemas(List.of(other, reversed));
    assertThat(JsonUtils.toJson(first)).isEqualTo(JsonUtils.toJson(second));
    assertThat(first).extracting(ToolSchema::getName).containsExactly("a", "z");
    var last = first.getLast();
    assertThat(last.getParameters()).isEqualTo(original.getParameters());
    assertThat(last.getDescription()).isEqualTo(original.getDescription());
    assertThat(last.getStrict()).isTrue();
    assertThat(last.getOutputSchema()).isEqualTo(original.getOutputSchema());
    assertThat(fields.keySet()).containsExactly("type", "enum");
    assertThat(ModelToolCatalog.schemas(List.of())).isEmpty();
  }

  private static ToolSchema sample(String name, Map<String, Object> fields) {
    return ToolSchema.builder()
        .name(name)
        .description("说明")
        .strict(true)
        .parameters(Map.of("anyOf", List.of(fields, Map.of("type", "boolean"))))
        .outputSchema(Map.of("properties", fields))
        .build();
  }
}
