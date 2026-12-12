package com.donts.backend.agent.application.content;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

class AgentRichBlockContractTest {
  record Example(String language, String field, int max, Map<String, Object> base, Object item) {}

  static Stream<Example> examples() throws IOException {
    var json = Files.readString(Path.of("../../contracts/agent/rich-blocks.json"));
    return Stream.of(JsonUtils.fromJson(json, Example[].class));
  }

  @ParameterizedTest
  @MethodSource("examples")
  void followsClientLimits(Example example) {
    var body = new HashMap<>(example.base());
    for (int size : new int[] {0, 1, example.max(), example.max() + 1}) {
      body.put(example.field(), Collections.nCopies(size, example.item()));
      var error = RichBlockValidator.validate(example.language(), JsonUtils.toJson(body));
      assertThat(error == null).as("size %s", size).isEqualTo(size > 0 && size <= example.max());
    }
  }

  @Test
  void acceptsAllClientMindmapDirections() {
    for (var layout : new String[] {"left", "right", "both"}) {
      assertThat(
              RichBlockValidator.validate(
                  "dontskb-mindmap", "---\nlayout: " + layout + "\n---\n# 调研\n## 资料"))
          .isNull();
    }
  }
}
