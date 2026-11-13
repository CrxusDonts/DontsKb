package com.donts.backend.agent.infrastructure.tavily;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;

class TavilyResponseReaderTest {
  @Test
  void researchMustContainAnActualNonblankReport() {
    String body =
        JsonUtils.toJson(
            Map.of(
                "request_id",
                UUID.randomUUID().toString(),
                "status",
                "completed",
                "content",
                " ",
                "sources",
                List.of()));
    assertThatThrownBy(() -> TavilyResponseReader.read(TavilyOperation.RESULT, body))
        .isInstanceOf(TavilyCallException.class);
  }

  @Test
  void jsonEscapingAndUnicodeCannotExceedTheMaterialBudget() {
    String content = "\u0000".repeat(20000) + "中文😀".repeat(5000);
    String research =
        JsonUtils.toJson(
            Map.of(
                "request_id",
                UUID.randomUUID().toString(),
                "status",
                "completed",
                "content",
                content,
                "sources",
                List.of(Map.of("url", "https://example.org/", "title", "public source"))));
    TavilyResponse response = TavilyResponseReader.read(TavilyOperation.RESULT, research);
    assertThat(response.text().getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(60000);
    assertThat(response.text()).contains("limitations");
    Map<String, Object> source =
        Map.of("url", "https://example.org/", "title", "source", "content", content);
    String search = JsonUtils.toJson(Map.of("results", Collections.nCopies(5, source)));
    assertThat(
            TavilyResponseReader.read(TavilyOperation.SEARCH, search)
                .text()
                .getBytes(StandardCharsets.UTF_8)
                .length)
        .isLessThanOrEqualTo(60000);
  }

  @Test
  void onlySafeSourcesAndExplicitPartialFailureMetadataAreKept() {
    String body =
        JsonUtils.toJson(
            Map.of(
                "results",
                List.of(
                    Map.of("url", "http://127.0.0.1/", "content", "private"),
                    Map.of("url", "https://example.org/", "content", "read")),
                "failed_results",
                List.of(
                    Map.of(
                        "url",
                        "https://example.org/missing",
                        "error",
                        "secret-bearing provider diagnostic"))));
    TavilyResponse response = TavilyResponseReader.read(TavilyOperation.SEARCH, body);
    assertThat(response.text())
        .contains("https://example.org/", "limitations")
        .doesNotContain("127.0.0.1", "secret-bearing");
  }
}
