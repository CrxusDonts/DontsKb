package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.common.error.ErrorCode;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

class OpenApiContractTest {
  @Test
  void publishedContractContainsEveryBusinessCodeAndResolvesItsCompleteReferenceGraph()
      throws Exception {
    try (InputStream source = getClass().getResourceAsStream("/static/openapi.yaml")) {
      assertThat(source).isNotNull();
      Map<?, ?> api = new Yaml(new SafeConstructor(new LoaderOptions())).load(source);
      Map<?, ?> components = (Map<?, ?>) api.get("components");
      Map<?, ?> schemas = (Map<?, ?>) components.get("schemas");
      Map<?, ?> error = (Map<?, ?>) schemas.get("Error");
      Map<?, ?> properties = (Map<?, ?>) error.get("properties");
      Map<?, ?> code = (Map<?, ?>) properties.get("code");
      assertThat((List<?>) code.get("enum"))
          .extracting(Object::toString)
          .containsExactlyInAnyOrderElementsOf(
              Arrays.stream(ErrorCode.values()).map(ErrorCode::getCode).toList());

      // 完整扫描引用，不能只检查已被某个生成客户端实际触达的分支。
      Deque<Object> remaining = new ArrayDeque<>();
      remaining.add(api);
      Set<String> operations = new HashSet<>();
      while (!remaining.isEmpty()) {
        Object current = remaining.removeFirst();
        if (current instanceof Map<?, ?> map) {
          if (map.get("$ref") instanceof String reference) {
            assertThat(reference).startsWith("#/");
            Object target = api;
            for (String segment : reference.substring(2).split("/")) {
              assertThat(target).isInstanceOf(Map.class);
              target = ((Map<?, ?>) target).get(segment.replace("~1", "/").replace("~0", "~"));
              assertThat(target).as("reference %s", reference).isNotNull();
            }
          }
          if (map.get("operationId") instanceof String operation) {
            assertThat(operation).isNotBlank();
            assertThat(operations.add(operation)).as("unique operation %s", operation).isTrue();
          }
          map.values().stream().filter(value -> value != null).forEach(remaining::addLast);
        } else if (current instanceof List<?> list) {
          list.stream().filter(value -> value != null).forEach(remaining::addLast);
        }
      }
      assertThat(operations).isNotEmpty();
    }
  }
}
