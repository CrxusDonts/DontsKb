package com.donts.backend.agent.infrastructure.tavily;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;

class TavilyResponseReaderTest {
  @Test
  void extractionAndCrawlRetainTheWholeBodyIncludingLargeUnicodeTail() {
    String original = "开头\n" + "正文😀与引号\"\n".repeat(6000) + "\n网页最后一段-END";
    String body =
        JsonUtils.toJson(
            Map.of(
                "results",
                List.of(Map.of("url", "https://example.org/article", "raw_content", original)),
                "failed_results",
                List.of(
                    Map.of("url", "https://example.org/missing", "error", "private diagnostic"))));
    for (TavilyOperation operation : List.of(TavilyOperation.EXTRACT, TavilyOperation.CRAWL)) {
      Map<?, ?> evidence =
          JsonUtils.fromJson(TavilyResponseReader.read(operation, body).text(), Map.class);
      Map<?, ?> source = (Map<?, ?>) ((List<?>) evidence.get("sources")).getFirst();
      assertThat(source.get("content")).isEqualTo(original);
      assertThat(source.get("url")).isEqualTo("https://example.org/article");
      assertThat(evidence.get("limitations").toString()).contains("部分网页提取失败");
      assertThat(evidence.toString()).doesNotContain("private diagnostic", "3000字节");
    }
  }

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
