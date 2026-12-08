package com.donts.backend.agent.application.capability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.capability.dto.FrozenMcpScope;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.mcp.dto.McpConnectionView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

/** Task 7 TDD：验证 21 原语工具目录、按需条件挂载及零旧 48 工具名残留。 */
class CapabilityAdmissionV3Test {
  private static final Set<String> CORE_NINE =
      Set.of(
          "read_doc",
          "write_doc",
          "edit_doc",
          "search",
          "read_ref",
          "capture",
          "manage_doc",
          "manage_blog",
          "workspace",
          "ask_user",
          "delegate_tasks",
          "manage_schedule");

  private static final Set<String> ALL_TWENTY_ONE =
      Set.of(
          "read_doc",
          "write_doc",
          "edit_doc",
          "render_diagram",
          "read_file",
          "write_file",
          "edit_file",
          "execute",
          "publish_output",
          "search",
          "read_ref",
          "capture",
          "manage_doc",
          "manage_blog",
          "workspace",
          "web_search",
          "web_fetch",
          "ask_user",
          "delegate_tasks",
          "manage_schedule",
          "load_skill",
          "memory",
          "mcp_discover",
          "mcp_call");

  private static final Set<String> LEGACY_NAMES =
      Set.of(
          "search_knowledge",
          "read_document",
          "read_capture",
          "create_capture_note",
          "list_connection_tools",
          "query_connection",
          "list_connection_actions",
          "prepare_connection_action",
          "request_mcp_access",
          "open_reference",
          "search_references",
          "memory_save",
          "memory_correct",
          "memory_forget",
          "recall_episodes",
          "tavily_search",
          "tavily_extract",
          "tavily_crawl",
          "tavily_research",
          "tavily_research_result",
          "prepare_document_create",
          "prepare_document_edit",
          "apply_document_candidate",
          "read_execution_result",
          "list_files",
          "glob_files",
          "grep_files",
          "inspect_sandbox_image",
          "sync_materials_to_sandbox",
          "publish_workspace_output",
          "load_skill_through_path");

  @Test
  void basicChatWithoutIntegrationsAdmitsOnlyCoreTools() {
    CapabilityStore store = mock(CapabilityStore.class);
    when(store.frozenScopes("owner", "task-1", "session")).thenReturn(List.of());
    SandboxAvailability sandbox = mock(SandboxAvailability.class);
    AgentSkills skills = mock(AgentSkills.class);
    when(skills.freezeForTask(eq("owner"), any())).thenReturn(List.of());
    ToolServiceConnections connections = mock(ToolServiceConnections.class);
    when(connections.freeze(eq("owner"), eq("task-1"), any())).thenReturn(Optional.empty());
    ObjectProvider<AssetUploadApi> uploads = emptyProvider();
    PersonalMemoryStore memoryStore = mock(PersonalMemoryStore.class);
    when(memoryStore.settings("owner")).thenReturn(new MemorySettings(false, 1L));
    McpConnectionStore mcpStore = mock(McpConnectionStore.class);
    when(mcpStore.list("owner")).thenReturn(List.of());

    CapabilityAdmission admission =
        new CapabilityAdmission(
            store,
            sandbox,
            skills,
            connections,
            uploads,
            providerOf(memoryStore),
            providerOf(mcpStore));

    admission.freeze(
        new SessionReference("owner", "session"),
        "task-1",
        ExecutionInputs.empty(),
        null,
        List.of(),
        List.of(),
        null,
        false,
        ApprovalMode.DEFAULT);

    ArgumentCaptor<CapabilitySnapshot> captor = ArgumentCaptor.forClass(CapabilitySnapshot.class);
    verify(store).insert(eq("owner"), captor.capture());
    CapabilitySnapshot snapshot = captor.getValue();

    assertThat(snapshot.toolNames()).containsExactlyInAnyOrderElementsOf(CORE_NINE);
    assertThat(snapshot.askToolNames())
        .containsExactlyInAnyOrder(
            "write_doc", "edit_doc", "capture", "manage_doc", "manage_blog", "workspace");
    assertThat(TaskToolCatalog.expected(snapshot)).containsExactlyInAnyOrderElementsOf(CORE_NINE);
  }

  @Test
  void memoryAndMcpAndDiagramAndSkillMountConditionally() {
    CapabilityStore store = mock(CapabilityStore.class);
    FrozenMcpScope frozenScope =
        FrozenMcpScope.builder()
            .connectionId("conn-1")
            .connectionName("Linear")
            .toolName("list_issues")
            .catalogHash("hash")
            .grantId("grant-1")
            .resourceScope("team:eng")
            .build();
    when(store.frozenScopes("owner", "task-full", "session")).thenReturn(List.of(frozenScope));
    SandboxAvailability sandbox = mock(SandboxAvailability.class);
    when(sandbox.available("owner")).thenReturn(true);
    AgentSkills skills = mock(AgentSkills.class);
    FrozenSkill skill =
        FrozenSkill.builder()
            .id("skill-1")
            .name("slide-deck")
            .description("制作演示文稿")
            .revision(1L)
            .pinned(false)
            .hasFiles(true)
            .build();
    when(skills.freezeForTask(eq("owner"), any())).thenReturn(List.of(skill));
    ToolServiceConnections connections = mock(ToolServiceConnections.class);
    ToolServiceConnection e2bConn =
        ToolServiceConnection.builder()
            .ownerId("owner")
            .provider(ToolServiceProvider.E2B)
            .version("v1")
            .apiKey("e2b-key")
            .build();
    ToolServiceConnection tavilyConn =
        ToolServiceConnection.builder()
            .ownerId("owner")
            .provider(ToolServiceProvider.TAVILY)
            .version("v1")
            .apiKey("tavily-key")
            .build();
    when(connections.freeze("owner", "task-full", ToolServiceProvider.E2B))
        .thenReturn(Optional.of(e2bConn));
    when(connections.freeze("owner", "task-full", ToolServiceProvider.TAVILY))
        .thenReturn(Optional.of(tavilyConn));
    AssetUploadApi uploadApi = mock(AssetUploadApi.class);
    PersonalMemoryStore memoryStore = mock(PersonalMemoryStore.class);
    when(memoryStore.settings("owner")).thenReturn(new MemorySettings(true, 1L));
    McpConnectionStore mcpStore = mock(McpConnectionStore.class);
    when(mcpStore.list("owner"))
        .thenReturn(
            List.of(
                McpConnectionView.builder()
                    .id("conn-1")
                    .name("Linear")
                    .profile("linear")
                    .endpoint("https://mcp.linear.app")
                    .build()));

    CapabilityAdmission admission =
        new CapabilityAdmission(
            store,
            sandbox,
            skills,
            connections,
            providerOf(uploadApi),
            providerOf(memoryStore),
            providerOf(mcpStore));

    admission.freeze(
        new SessionReference("owner", "session"),
        "task-full",
        ExecutionInputs.empty(),
        "default",
        List.of("skill-1"),
        List.of(),
        null,
        false,
        ApprovalMode.BYPASS);

    ArgumentCaptor<CapabilitySnapshot> captor = ArgumentCaptor.forClass(CapabilitySnapshot.class);
    verify(store).insert(eq("owner"), captor.capture());
    CapabilitySnapshot snapshot = captor.getValue();

    assertThat(snapshot.toolNames()).containsExactlyInAnyOrderElementsOf(ALL_TWENTY_ONE);
    assertThat(snapshot.askToolNames())
        .containsExactlyInAnyOrder(
            "write_doc",
            "edit_doc",
            "capture",
            "manage_doc",
            "manage_blog",
            "workspace",
            "mcp_call");
    assertThat(snapshot.mcpScopes())
        .hasSize(1)
        .extracting(McpScope::toolName)
        .containsExactly("list_issues");
    assertThat(TaskToolCatalog.expected(snapshot))
        .containsExactlyInAnyOrderElementsOf(ALL_TWENTY_ONE);

    // 定时任务不暴露 manage_schedule。
    when(store.frozenScopes("owner", "task-sched", "session")).thenReturn(List.of());
    when(connections.freeze(eq("owner"), eq("task-sched"), any())).thenReturn(Optional.empty());
    when(skills.freezeForTask(eq("owner"), any())).thenReturn(List.of());
    when(memoryStore.settings("owner")).thenReturn(new MemorySettings(false, 1L));
    when(mcpStore.list("owner")).thenReturn(List.of());
    admission.freeze(
        new SessionReference("owner", "session"),
        "task-sched",
        ExecutionInputs.empty(),
        null,
        List.of(),
        List.of(),
        null,
        true,
        ApprovalMode.DEFAULT);
    ArgumentCaptor<CapabilitySnapshot> schedCaptor =
        ArgumentCaptor.forClass(CapabilitySnapshot.class);
    verify(store, org.mockito.Mockito.times(2)).insert(eq("owner"), schedCaptor.capture());
    CapabilitySnapshot schedSnapshot = schedCaptor.getAllValues().getLast();
    assertThat(schedSnapshot.toolNames())
        .doesNotContain(AgentToolNames.MANAGE_SCHEDULE)
        .hasSize(11);
  }

  @Test
  void catalogCoversEveryToolNameWithChineseLabel() {
    Map<String, AgentToolMetadata> all = AgentToolCatalog.all();
    assertThat(all.keySet()).containsAll(ALL_TWENTY_ONE);
    assertThat(all.keySet()).contains(AgentToolCatalog.CONTEXT_COMPACTION);
    assertThat(all.keySet()).doesNotContainAnyElementsOf(LEGACY_NAMES);
    for (String name : ALL_TWENTY_ONE) {
      AgentToolMetadata meta = all.get(name);
      assertThat(meta).as("目录必须包含 %s", name).isNotNull();
      assertThat(meta.displayLabel()).as("标签非空 %s", name).isNotBlank();
      assertThat(meta.category()).as("分类非空 %s", name).isNotNull();
    }
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> providerOf(T instance) {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(instance);
    return provider;
  }

  @SuppressWarnings("unchecked")
  private static <T> ObjectProvider<T> emptyProvider() {
    ObjectProvider<T> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(null);
    return provider;
  }
}
