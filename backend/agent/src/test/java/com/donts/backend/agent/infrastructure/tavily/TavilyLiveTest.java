package com.donts.backend.agent.infrastructure.tavily;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.common.json.JsonUtils;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import tools.jackson.databind.JsonNode;

/**
 * 单独显式启用的真实供应商验收；不读取日常数据库，不输出密钥或正文。
 */
@EnabledIfEnvironmentVariable(named = "TAVILY_LIVE", matches = "true")
class TavilyLiveTest {
  @Test
  void realSearchExtractCrawlAndResearchProduceSourcesAndAFinishedReport() throws Exception {
    var connections =
        com.donts.backend.agent.ToolServiceFixtures.connections(
            Objects.requireNonNull(System.getenv("TEST_TAVILY_API_KEY")), null);
    try (TavilyClient client =
        new TavilyClient(
            connections,
            owner ->
                com.donts.backend.agent.infrastructure.serviceconfig
                    .ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false))) {
      TavilyResponse search =
          call(
              client,
              TavilyOperation.SEARCH,
              Map.of("query", "Java 25 virtual threads official documentation", "maxResults", 1));
      assertThat(JsonUtils.fromJson(search.text(), JsonNode.class).path("sources").size())
          .isPositive();
      System.out.println("REAL Tavily Search: returned public sources.");
      TavilyResponse extract =
          call(
              client,
              TavilyOperation.EXTRACT,
              Map.of(
                  "urls",
                  List.of("https://docs.tavily.com/documentation/api-reference/endpoint/search")));
      assertThat(JsonUtils.fromJson(extract.text(), JsonNode.class).path("sources").size())
          .isPositive();
      System.out.println("REAL Tavily Extract: returned public page content.");
      TavilyResponse crawl =
          call(
              client,
              TavilyOperation.CRAWL,
              Map.of(
                  "url",
                  "https://docs.tavily.com/documentation/api-reference/endpoint/search",
                  "limit",
                  1));
      System.out.println(
          "REAL Tavily Crawl limits: "
              + JsonUtils.fromJson(crawl.text(), JsonNode.class).path("limitations"));
      assertThat(JsonUtils.fromJson(crawl.text(), JsonNode.class).path("sources").size())
          .isPositive();
      System.out.println(
          "REAL Tavily Crawl: returned content with limit=1 and allow_external=false.");
      TavilyResponse research =
          call(
              client,
              TavilyOperation.RESEARCH,
              Map.of(
                  "input",
                  "Using only https://docs.tavily.com/documentation/api-reference/endpoint/search, state the Search endpoint HTTP method and URL in two sentences with one citation."));
      assertThat(research.requestId()).isNotBlank();
      System.out.println(
          "REAL Tavily Research: accepted a mini asynchronous job; polling the same ID.");
      long deadline = System.nanoTime() + Duration.ofMinutes(3).toNanos();
      TavilyResponse result;
      do {
        result = call(client, TavilyOperation.RESULT, Map.of("researchId", research.requestId()));
        if (result.status().equals("completed")) {
          break;
        }
        assertThat(result.status()).isEqualTo("submitted");
        Thread.sleep(5000);
      } while (System.nanoTime() < deadline);
      assertThat(result.status())
          .as("real research must finish, not merely return an ID")
          .isEqualTo("completed");
      assertThat(JsonUtils.fromJson(result.text(), JsonNode.class).path("report").asText())
          .isNotBlank();
      System.out.println(
          "REAL Tavily Research: completed report and citation sources retrieved by the original ID.");
    }
  }

  private TavilyResponse call(
      TavilyClient client, TavilyOperation operation, Map<String, Object> input) {
    return client.execute(
        "owner", "version", TavilyRequest.parse(operation, input), () -> {}, () -> true);
  }
}
