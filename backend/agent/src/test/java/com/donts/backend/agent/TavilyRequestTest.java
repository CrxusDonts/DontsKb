package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.application.tavily.dto.TavilyRequest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class TavilyRequestTest {
  @Test
  void extractionCannotUseQueryToReplaceFullTextWithRankedSnippets() {
    assertThatThrownBy(
            () ->
                TavilyRequest.parse(
                    TavilyOperation.EXTRACT,
                    Map.of("urls", List.of("https://example.org/article"), "query", "key points")))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void fourOperationsUseBoundedServerOwnedParameters() {
    assertThat(TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "Java 25")).parameters())
        .containsEntry("search_depth", "basic")
        .containsEntry("max_results", 5)
        .containsEntry("auto_parameters", false)
        .containsEntry("include_answer", false);
    assertThat(
            TavilyRequest.parse(
                    TavilyOperation.EXTRACT, Map.of("urls", List.of("https://example.org/")))
                .parameters())
        .containsEntry("extract_depth", "basic")
        .containsEntry("format", "markdown");
    assertThat(
            TavilyRequest.parse(
                    TavilyOperation.CRAWL, Map.of("url", "https://example.org/", "limit", 2))
                .parameters())
        .containsEntry("max_depth", 1)
        .containsEntry("max_breadth", 5)
        .containsEntry("allow_external", false)
        .containsEntry("limit", 2);
    assertThat(
            TavilyRequest.parse(
                    TavilyOperation.RESEARCH, Map.of("input", "Explain Java 25 virtual threads"))
                .parameters())
        .containsEntry("model", "mini")
        .containsEntry("stream", false)
        .containsEntry("output_length", "short");
  }

  @Test
  void unknownParametersAndOversizedRequestsNeverReachTheProvider() {
    assertThatThrownBy(
            () ->
                TavilyRequest.parse(
                    TavilyOperation.SEARCH, Map.of("query", "q", "api_key", "injected")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () -> TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "x".repeat(401))))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                TavilyRequest.parse(TavilyOperation.SEARCH, Map.of("query", "q", "maxResults", 6)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                TavilyRequest.parse(
                    TavilyOperation.CRAWL, Map.of("url", "https://example.org/", "limit", 1.5)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                TavilyRequest.parse(
                    TavilyOperation.EXTRACT,
                    Map.of(
                        "urls",
                        List.of(
                            "https://example.org/a",
                            "https://example.org/b",
                            "https://example.org/c",
                            "https://example.org/d"))))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void privateAddressesAndCredentialBearingUrlsAreRejected() {
    for (String url :
        List.of(
            "file:///etc/passwd",
            "http://localhost/a",
            "http://127.0.0.1/",
            "http://10.1.2.3/",
            "http://169.254.169.254/",
            "http://[::1]/",
            "http://[::ffff:127.0.0.1]/",
            "https://owner:secret@example.org/",
            "https://example.org/?api_key=secret",
            "https://db.internal/")) {
      assertThatThrownBy(
              () -> TavilyRequest.parse(TavilyOperation.EXTRACT, Map.of("urls", List.of(url))))
          .as(url)
          .isInstanceOf(IllegalArgumentException.class);
    }
  }
}
