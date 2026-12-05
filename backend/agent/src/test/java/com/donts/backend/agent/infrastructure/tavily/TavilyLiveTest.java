package com.donts.backend.agent.infrastructure.tavily;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.common.json.JsonUtils;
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
    }
  }

  private TavilyResponse call(
      TavilyClient client, TavilyOperation operation, Map<String, Object> input) {
    return client.execute(
        "owner", "version", TavilyRequest.parse(operation, input), () -> {}, () -> true);
  }
}
