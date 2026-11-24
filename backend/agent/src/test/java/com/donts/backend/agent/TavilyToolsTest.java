package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.*;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.tavily.TavilyResearch;
import com.donts.backend.agent.application.tavily.dto.*;
import com.donts.backend.agent.application.tavily.port.TavilyGateway;
import com.donts.backend.agent.infrastructure.engine.tavily.TavilyTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class TavilyToolsTest {
  final TavilyGateway gateway = mock(TavilyGateway.class);
  final TavilyResearch research = mock(TavilyResearch.class);
  final KnowledgeMaterials materials = mock(KnowledgeMaterials.class);
  final TaskFence tasks = mock(TaskFence.class);
  final TaskMaterialStore materialStore = mock(TaskMaterialStore.class);
  final TavilyTools tools =
      new TavilyTools(gateway, research, materials, tasks, materialStore, Schedulers.immediate());
  final RunLease lease =
      RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();

  @BeforeEach
  void setup() {
    when(tasks.fenced(any(), any())).thenAnswer(i -> ((Supplier<?>) i.getArgument(1)).get());
    when(materials.external(
            eq(lease), anyString(), anyString(), anyString(), anyString(), any(MaterialCard.class)))
        .thenAnswer(
            i -> {
              MaterialView metadata =
                  MaterialView.builder()
                      .id(i.getArgument(1))
                      .title(i.getArgument(3))
                      .externalSource(i.getArgument(2))
                      .characters(((String) i.getArgument(4)).length())
                      .card(i.getArgument(5))
                      .build();
              return new MaterialContent(metadata, i.getArgument(4), null);
            });
  }

  ToolResultBlock call(String name, Map<String, Object> input) {
    Toolkit toolkit = tools.toolkit(lease, () -> true);
    ToolUseBlock use = ToolUseBlock.builder().id("call").name(name).input(input).build();
    ToolCallParam params = ToolCallParam.builder().toolUseBlock(use).input(input).build();
    return toolkit.getTool(name).callAsync(params).block();
  }

  @Test
  void missingKeyDoesNotAdvertiseAnyTavilyCapability() {
    assertThat(tools.toolkit(lease, () -> true).getToolNames()).isEmpty();
    when(gateway.available(any(), any())).thenReturn(true);
    assertThat(tools.toolkit(lease, () -> true).getToolNames())
        .containsExactlyInAnyOrderElementsOf(TavilyOperation.NAMES);
  }

  @Test
  void successfulReadIsFrozenAsOwnerTaskEvidenceAndReturnedWithItsCitationIdentity() {
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", "source evidence"));
    ToolResultBlock result = call("tavily_search", Map.of("query", "Java 25"));
    assertThat(result.getOutput().toString()).contains("source evidence", "materialId");
    verify(materials)
        .external(
            eq(lease),
            anyString(),
            startsWith("tavily:"),
            anyString(),
            eq("source evidence"),
            argThat(
                card ->
                    card != null
                        && card.kind() == MaterialCardKind.WEB_SEARCH
                        && "source evidence".equals(card.summary())));
  }

  @Test
  void leaseFailurePreventsSendingAnyInformationToTheProvider() {
    when(gateway.available(any(), any())).thenReturn(true);
    doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST)).when(tasks).fenced(any(), any());
    assertThatThrownBy(() -> call("tavily_search", Map.of("query", "private question")))
        .isInstanceOf(BusinessException.class);
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void unknownArgumentsCannotInjectAProviderEndpointOrASecret() {
    when(gateway.available(any(), any())).thenReturn(true);
    ToolResultBlock result =
        call("tavily_search", Map.of("query", "q", "endpoint", "http://localhost/"));
    assertThat(result.getOutput().toString()).contains("invalid_input");
    verify(gateway, never()).execute(any(), any(), any(), any(), any());
  }

  @Test
  void lostLeaseAfterProviderResponseCannotPublishEvidence() {
    when(gateway.available(any(), any())).thenReturn(true);
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenAnswer(
            i -> {
              doThrow(new BusinessException(ErrorCode.AGENT_LEASE_LOST))
                  .when(tasks)
                  .fenced(any(), any());
              return new TavilyResponse(null, "completed", "should not publish");
            });
    assertThatThrownBy(() -> call("tavily_search", Map.of("query", "q")))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(materials);
  }

  @Test
  void structuredSearchExtractAndResearchFreezeReadableMarkdownAndMaterialCards() {
    when(gateway.available(any(), any())).thenReturn(true);
    when(materials.webpage(
            eq(lease), anyString(), anyString(), anyString(), anyString(), any(MaterialCard.class)))
        .thenAnswer(
            i -> {
              MaterialView metadata =
                  MaterialView.builder()
                      .id(i.getArgument(1))
                      .title(i.getArgument(3))
                      .externalSource(i.getArgument(2))
                      .characters(((String) i.getArgument(4)).length())
                      .card(i.getArgument(5))
                      .build();
              return new MaterialContent(metadata, i.getArgument(4), null);
            });

    String searchJson =
        "{\"sources\":[{\"url\":\"https://example.org/piagent\",\"title\":\"PiAgent"
            + " Architecture\",\"content\":\"PiAgent uses modular"
            + " runtime.\"},{\"url\":\"https://example.org/notes\",\"title\":\"Release"
            + " Notes\",\"content\":\"Updated in 2026.\"}],\"limitations\":[\"来源数量已按本地上限截断。\"]}";
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", searchJson));
    ToolResultBlock searchResult = call("tavily_search", Map.of("query", "PiAgent architecture"));
    assertThat(searchResult.getOutput().toString()).contains("PiAgent uses modular runtime.");
    var searchTitle = org.mockito.ArgumentCaptor.forClass(String.class);
    var searchBody = org.mockito.ArgumentCaptor.forClass(String.class);
    var searchCard = org.mockito.ArgumentCaptor.forClass(MaterialCard.class);
    verify(materials)
        .external(
            eq(lease),
            anyString(),
            startsWith("tavily:search:"),
            searchTitle.capture(),
            searchBody.capture(),
            searchCard.capture());
    assertThat(searchTitle.getValue()).isEqualTo("Tavily 搜索 · PiAgent architecture");
    assertThat(searchBody.getValue())
        .doesNotStartWith("{\"sources\":")
        .contains(
            "1. PiAgent Architecture",
            "来源：https://example.org/piagent",
            "PiAgent uses modular runtime.",
            "2. Release Notes",
            "说明：来源数量已按本地上限截断。");
    assertThat(searchCard.getValue().kind()).isEqualTo(MaterialCardKind.WEB_SEARCH);
    assertThat(searchCard.getValue().subtitle()).isEqualTo("example.org · 共 2 条来源");
    assertThat(searchCard.getValue().summary()).isEqualTo("PiAgent uses modular runtime.");
    assertThat(searchCard.getValue().url()).isEqualTo("https://example.org/piagent");
    assertThat(searchCard.getValue().items()).hasSize(2);
    assertThat(searchCard.getValue().items().getFirst().domain()).isEqualTo("example.org");

    String extractJson =
        "{\"sources\":[{\"url\":\"https://example.org/doc\",\"title\":\"PiAgent Design"
            + " Doc\",\"content\":\"Full article text.\"}],\"limitations\":[]}";
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", extractJson));
    call("tavily_extract", Map.of("urls", List.of("https://example.org/doc")));
    var extractTitle = org.mockito.ArgumentCaptor.forClass(String.class);
    var extractBody = org.mockito.ArgumentCaptor.forClass(String.class);
    var extractCard = org.mockito.ArgumentCaptor.forClass(MaterialCard.class);
    verify(materials)
        .webpage(
            eq(lease),
            anyString(),
            startsWith("tavily:extract:"),
            extractTitle.capture(),
            extractBody.capture(),
            extractCard.capture());
    assertThat(extractTitle.getValue()).isEqualTo("Tavily 网页 · PiAgent Design Doc");
    assertThat(extractBody.getValue())
        .doesNotStartWith("{\"sources\":")
        .contains("PiAgent Design Doc", "来源：https://example.org/doc", "Full article text.");
    assertThat(extractCard.getValue().kind()).isEqualTo(MaterialCardKind.WEB_PAGE);
    assertThat(extractCard.getValue().subtitle()).isEqualTo("example.org");
    assertThat(extractCard.getValue().summary()).isEqualTo("Full article text.");
    assertThat(extractCard.getValue().url()).isEqualTo("https://example.org/doc");
    assertThat(extractCard.getValue().items()).hasSize(1);

    String crawlJson =
        "{\"sources\":[{\"url\":\"https://docs.example.org/a\",\"title\":\"Guide"
            + " A\",\"content\":\"First page"
            + " body.\"},{\"url\":\"https://docs.example.org/b\",\"title\":\"Guide"
            + " B\",\"content\":\"Second page body.\"}],\"limitations\":[]}";
    when(gateway.execute(any(), any(), any(), any(), any()))
        .thenReturn(new TavilyResponse(null, "completed", crawlJson));
    call("tavily_crawl", Map.of("url", "https://docs.example.org"));
    var crawlCard = org.mockito.ArgumentCaptor.forClass(MaterialCard.class);
    verify(materials)
        .webpage(
            eq(lease),
            anyString(),
            startsWith("tavily:crawl:"),
            anyString(),
            anyString(),
            crawlCard.capture());
    assertThat(crawlCard.getValue().kind()).isEqualTo(MaterialCardKind.WEB_PAGE);
    assertThat(crawlCard.getValue().subtitle()).isEqualTo("docs.example.org · 共 2 页");
    assertThat(crawlCard.getValue().items()).hasSize(2);

    String researchId = UUID.randomUUID().toString();
    String researchJson =
        "{\"report\":\"# PiAgent 最新架构\\n"
            + "核心分层说明。\",\"sources\":[{\"url\":\"https://example.org/pi\",\"title\":\"PiAgent"
            + " Repo\"}],\"limitations\":[]}";
    TavilyResearchJob job =
        TavilyResearchJob.builder().id(researchId).state(TavilyResearchState.SUBMITTED).build();
    when(research.bound(lease, researchId)).thenReturn(job);
    when(materialStore.material(lease, "tavily:research:" + researchId))
        .thenReturn(Optional.empty());
    when(research.result(eq(lease), eq(researchId), any()))
        .thenReturn(new TavilyResponse(researchId, "completed", researchJson));
    call("tavily_research_result", Map.of("researchId", researchId));
    var researchTitle = org.mockito.ArgumentCaptor.forClass(String.class);
    var researchBody = org.mockito.ArgumentCaptor.forClass(String.class);
    var researchCard = org.mockito.ArgumentCaptor.forClass(MaterialCard.class);
    verify(materials)
        .external(
            eq(lease),
            anyString(),
            eq("tavily:research:" + researchId),
            researchTitle.capture(),
            researchBody.capture(),
            researchCard.capture());
    assertThat(researchTitle.getValue()).isEqualTo("Tavily 研究 · PiAgent 最新架构");
    assertThat(researchBody.getValue())
        .doesNotStartWith("{")
        .contains("# PiAgent 最新架构", "## 参考来源", "1. PiAgent Repo — https://example.org/pi");
    assertThat(researchCard.getValue().kind()).isEqualTo(MaterialCardKind.WEB_SEARCH);
    assertThat(researchCard.getValue().subtitle()).isEqualTo("example.org · 共 1 条来源");
    assertThat(researchCard.getValue().summary()).contains("PiAgent 最新架构", "核心分层说明");
    assertThat(researchCard.getValue().items()).hasSize(1);
  }
}
