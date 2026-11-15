package com.donts.backend.common.json;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.core.JacksonException;

class JsonUtilsTest {
  @Test
  void canonicalRequestEncodingIgnoresObjectKeyOrderButPreservesArrayOrder() {
    Map<String, Object> first = new LinkedHashMap<>();
    first.put("z", Map.of("b", 2, "a", 1));
    first.put("a", List.of("first", "second"));
    Map<String, Object> second = new LinkedHashMap<>();
    second.put("a", List.of("first", "second"));
    second.put("z", Map.of("a", 1, "b", 2));
    assertThat(JsonUtils.toCanonicalJson(first)).isEqualTo(JsonUtils.toCanonicalJson(second));
    assertThat(JsonUtils.toCanonicalJson(first))
        .isNotEqualTo(
            JsonUtils.toCanonicalJson(
                Map.of("z", Map.of("a", 1, "b", 2), "a", List.of("second", "first"))));
  }

  @Test
  void roundTripsUnicodeAndIsoTimeWhileKeepingExplicitProtocolNull() {
    Payload value = new Payload(1, "中文😀", Instant.parse("2026-11-07T00:00:00Z"), null, null);
    String encoded = JsonUtils.toJson(value);
    assertThat(encoded)
        .contains("\"time\":\"2026-11-07T00:00:00Z\"", "\"data\":null")
        .doesNotContain("optional");
    assertThat(JsonUtils.fromJson(encoded, Payload.class)).isEqualTo(value);
  }

  @Test
  void rejectsMalformedUnknownOrCoercedInputsWithoutReturningFallbackValues() {
    for (String json :
        List.of(
            "{invalid",
            "{\"revision\":1.9}",
            "{\"revision\":\"1\"}",
            "{\"revision\":null}",
            "{\"revision\":1,\"text\":12}",
            "{\"revision\":1,\"text\":true}",
            "{\"revision\":1,\"unknown\":1}")) {
      assertThatThrownBy(() -> JsonUtils.fromJson(json, Payload.class))
          .as(json)
          .isInstanceOf(JacksonException.class);
    }
  }

  /**
   * 验证实际共享的数据语义，显式空值不受统一非空策略过滤。
   *
   * @param revision 非空整数修订
   * @param text     Unicode 正文
   * @param time     UTC 时间字符串
   * @param optional 可省略的空字段
   * @param data     协议要求始终输出的字段
   */
  public record Payload(
      long revision,
      String text,
      Instant time,
      String optional,
      @JsonInclude(JsonInclude.Include.ALWAYS) String data) {}
}
