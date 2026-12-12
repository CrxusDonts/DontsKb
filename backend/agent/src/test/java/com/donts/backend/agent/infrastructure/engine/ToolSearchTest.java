package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.PromptFixtures;
import com.donts.backend.agent.application.embedding.port.ToolSemanticSearch;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.mcp.McpToolDirectory;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import reactor.core.scheduler.Schedulers;

class ToolSearchTest {
  private final Toolkit kit =
      new ToolSearch(null, (o, q, d) -> Map.of(), Schedulers.immediate())
          .toolkit(
              mock(RunLease.class),
              PromptFixtures.snapshot(Set.of(), false, false, false).toolNames(),
              false);

  @Test
  void externalFilterDoesNotSendPrivateIdentifiersForEmbeddingOrExpandLocalTools() {
    var remote = mock(McpToolDirectory.class);
    var vectors = mock(ToolSemanticSearch.class);
    var lease = mock(RunLease.class);
    var search = new ToolSearch(remote, vectors, Schedulers.immediate());
    var admitted = Set.of("mcp_call", "capture", "manage_doc");
    var mixed = search.toolkit(lease, admitted, false);
    var input =
        Map.<String, Object>of(
            "query", "capture", "connectionId", "private-connection", "kind", "read");
    when(remote.find(lease, "capture", "private-connection", "read"))
        .thenReturn(Map.of("tools", List.of(Map.of("toolName", "capture"))));
    var result = load(mixed, input);
    assertThat(result.getOutput().toString()).contains("toolName", "capture");
    assertThat(visible(receipt(result))).containsExactly("tool_search", "search");
    verify(remote).find(lease, "capture", "private-connection", "read");
    assertThat(load(search.toolkit(lease, admitted, true), input).getState())
        .isEqualTo(ToolResultState.ERROR);
    assertThat(visible(receipt(load(mixed, Map.of("query", "capture")))))
        .containsExactly("tool_search", "search", "capture");
    verifyNoMoreInteractions(remote);
    verifyNoInteractions(vectors);
  }

  @Test
  void intentSearchUsesOnlyAdmittedBuiltInSummariesAndCanAlsoReturnRemoteSchemas() {
    var remote = mock(McpToolDirectory.class);
    var lease = mock(RunLease.class);
    when(lease.ownerId()).thenReturn("tester");
    when(remote.find(lease, "暂存的灵感", null, "all"))
        .thenReturn(Map.of("tools", List.of(Map.of("toolName", "private_remote"))));
    ToolSemanticSearch vectors =
        (owner, query, descriptions) -> {
          assertThat(owner).isEqualTo("tester");
          assertThat(query).isEqualTo("暂存的灵感");
          assertThat(descriptions).containsOnlyKeys("capture", "manage_doc");
          return Map.of("capture", 0.9, "memory", 1.0);
        };
    var mixed =
        new ToolSearch(remote, vectors, Schedulers.immediate())
            .toolkit(lease, Set.of("capture", "manage_doc", "mcp_call", "search"), false);
    var result = load(mixed, Map.of("query", "暂存的灵感"));
    assertThat(result.getOutput().toString()).contains("private_remote");
    assertThat(result.getMetadata().get(ToolSearch.LOADED)).isEqualTo(List.of("capture"));
    assertThat(visible(receipt(result))).containsExactly("tool_search", "search", "capture");
  }

  @Test
  void exactNamesBypassEmbeddingsAndIntentExpandsOnlyRelevantTools() {
    var tools = List.of(AgentTool.CAPTURE, AgentTool.MANAGE_DOC);
    Supplier<Map<String, Double>> offline =
        () -> {
          throw new AssertionError();
        };
    assertThat(new ToolRanking("CAPTURE").select(tools, offline)).containsExactly("capture");
    assertThat(new ToolRanking("memory").select(tools, offline)).isEmpty();
    assertThat(new ToolRanking("manage_doc, capture").select(tools, offline))
        .containsExactlyInAnyOrder("capture", "manage_doc");
    var matches = Map.of("capture", 0.81, "manage_doc", 0.64);
    assertThat(new ToolRanking("暂存的灵感").select(tools, () -> matches)).containsExactly("capture");
    assertThat(new ToolRanking("目录").select(tools, () -> matches)).containsExactly("manage_doc");
    assertThat(new ToolRanking("天气预报").select(tools, () -> Map.of("capture", 0.11))).isEmpty();
    assertThat(new ToolRanking("documents inbox").select(tools, Map::of))
        .containsExactlyInAnyOrder("manage_doc", "capture");
  }

  @Test
  void combinesPurposeMatchesAndRejectsUnknownArguments() {
    for (String query :
        List.of(
            "收集箱与文章目录",
            "manage_doc capture",
            "manage_doc、capture",
            "管理文档目录和收集箱",
            "capture 和 manage_doc")) {
      assertThat(visible(receipt(load(Map.of("query", query)))))
          .as(query)
          .containsExactly("tool_search", "search", "capture", "manage_doc");
    }
    assertThat(visible(receipt(load(Map.of("query", "manage")))))
        .containsExactly("tool_search", "search");
    assertThat(load(Map.of("name", "capture")).getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(load(Map.of("query", " ")).getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(load(Map.of("query", "x".repeat(201))).getState()).isEqualTo(ToolResultState.ERROR);
  }

  @Test
  void neverAcceptsUnadmittedNamesOrActionArguments() {
    for (String name :
        List.of("memory", "manage_schedule", "execute", "search", "tool_search", "missing")) {
      assertThat(visible(receipt(load(Map.of("query", name)))))
          .containsExactly("tool_search", "search");
    }
    assertThat(load(Map.of("query", "capture", "action", "create")).getState())
        .isEqualTo(ToolResultState.ERROR);
  }

  @Test
  void eachRequestUsesOnlyTheSuccessfulToolReceiptsInItsOwnContext() {
    var inbox = load(Map.of("query", "capture"));
    var documents = load(Map.of("query", "manage_doc"));
    assertThat(inbox.getState()).isEqualTo(ToolResultState.SUCCESS);
    var first = receipt(inbox);
    var second = receipt(documents);
    assertThat(visible(first)).containsExactly("tool_search", "search", "capture");
    assertThat(visible(first, second, first))
        .containsExactly("tool_search", "search", "capture", "manage_doc");
    assertThat(visible(second)).containsExactly("tool_search", "search", "manage_doc");
    assertThat(visible()).containsExactly("tool_search", "search");
  }

  @Test
  void failureUserTextAndOtherToolMetadataCannotSelectSchemas() {
    var real = load(Map.of("query", "capture"));
    org.assertj.core.api.Assertions.assertThatIllegalArgumentException()
        .isThrownBy(() -> Msg.builder().role(MsgRole.USER).content(real).build());
    var text = Msg.builder().role(MsgRole.USER).textContent("tool_search capture").build();
    assertThat(
            visible(
                text,
                receipt(real.withState(ToolResultState.ERROR)),
                receipt(real.withIdAndName("id", "search"))))
        .containsExactly("tool_search", "search");
  }

  private ToolResultBlock load(Map<String, Object> args) {
    return load(kit, args);
  }

  private static ToolResultBlock load(Toolkit kit, Map<String, Object> args) {
    var use =
        ToolUseBlock.builder().name(AgentToolNames.TOOL_SEARCH).id("request").input(args).build();
    return kit.getTool(AgentToolNames.TOOL_SEARCH)
        .callAsync(ToolCallParam.builder().toolUseBlock(use).input(args).build())
        .block();
  }

  private static Msg receipt(ToolResultBlock block) {
    return Msg.builder().role(MsgRole.TOOL).content(block).build();
  }

  private static List<String> visible(Msg... messages) {
    var tools =
        List.of("tool_search", "search", "capture", "manage_doc", "manage_blog", "workspace")
            .stream()
            .map(
                name ->
                    ToolSchema.builder().name(name).parameters(Map.of()).description(name).build())
            .toList();
    var request = new ReasoningInput(List.of(messages), tools, null);
    return ModelToolCatalog.visible(request).tools().stream().map(ToolSchema::getName).toList();
  }
}
