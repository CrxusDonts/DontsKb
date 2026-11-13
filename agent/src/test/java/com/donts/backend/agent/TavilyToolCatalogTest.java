package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.infrastructure.engine.AgentToolCatalog;
import org.junit.jupiter.api.Test;

class TavilyToolCatalogTest {
  @Test
  void fixedDirectoryIncludesTheFourCapabilitiesAndResearchResultLookup() {
    assertThat(AgentToolCatalog.NAMES)
        .contains(
            "tavily_search",
            "tavily_extract",
            "tavily_crawl",
            "tavily_research",
            "tavily_research_result");
    assertThat(AgentToolCatalog.WRITES)
        .doesNotContain(
            "tavily_search",
            "tavily_extract",
            "tavily_crawl",
            "tavily_research",
            "tavily_research_result");
  }
}
