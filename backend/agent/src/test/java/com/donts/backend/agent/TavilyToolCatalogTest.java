package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import org.junit.jupiter.api.Test;

class TavilyToolCatalogTest {
  @Test
  void fixedDirectoryIncludesTheFourCapabilitiesAndResearchResultLookup() {
    assertThat(TaskToolCatalog.NON_SANDBOX_TOOLS)
        .contains(
            "tavily_search",
            "tavily_extract",
            "tavily_crawl",
            "tavily_research",
            "tavily_research_result");
    assertThat(AgentToolNames.WRITES)
        .doesNotContain(
            "tavily_search",
            "tavily_extract",
            "tavily_crawl",
            "tavily_research",
            "tavily_research_result");
  }
}
