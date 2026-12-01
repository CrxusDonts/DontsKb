package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** 校验任务准入冻结的能力快照与审批角色，实行单一目录强约束，不兼容旧版宽松沙箱缺口。 */
public final class TaskToolCatalog {
  /** 可选连接只读查询组。 */
  private static final Set<String> READ = Set.of(McpTools.LIST, McpTools.QUERY);

  /** 可选外部连接操作组。 */
  private static final Set<String> ACTION = Set.of(McpActionTools.LIST, McpActionTools.PREPARE);

  /** 可选文档作品准备组。 */
  private static final Set<String> ARTIFACT =
      Set.of(AgentToolNames.PREPARE_DOCUMENT_ARTIFACT, AgentToolNames.INSPECT_DOCUMENT_ARTIFACT);

  private TaskToolCatalog() {}

  /**
   * 校验冻结能力快照中的工具名集合、审批集合与分组完整性。
   *
   * @param snapshot 准入时冻结的能力快照
   * @return 校验通过的工具名集合
   */
  public static Set<String> expected(CapabilitySnapshot snapshot) {
    // 1. 计算基础必选工具集与最大允许工具集（含 open_reference 与当前全部增强工具）。
    Set<String> names = snapshot.toolNames();
    Set<String> mandatory = new HashSet<>(AgentToolCatalog.CORE_NAMES);
    mandatory.removeAll(READ);
    mandatory.removeAll(ACTION);
    mandatory.removeAll(ARTIFACT);
    Set<String> allowed = new HashSet<>(AgentToolCatalog.ALL_NAMES);
    applyCurrentCatalog(snapshot, mandatory, allowed);
    allowed.addAll(AgentToolCatalog.SANDBOX_NAMES);

    // 2. 校验审批角色集合与各能力分组必须成组出现或成组缺席；启用沙箱时必须精确匹配完整沙箱目录。
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolCatalog.WRITES);
    Set<String> sandboxActual = new HashSet<>(names);
    sandboxActual.retainAll(AgentToolCatalog.SANDBOX_NAMES);
    boolean sandboxMatch =
        snapshot.sandboxEnabled()
            ? sandboxActual.equals(AgentToolCatalog.SANDBOX_NAMES)
            : sandboxActual.isEmpty();
    if (!allowed.containsAll(names)
        || !names.containsAll(mandatory)
        || !asks.equals(snapshot.askToolNames())
        || !completeGroup(names, READ)
        || !completeGroup(names, ACTION)
        || !completeGroup(names, TavilyOperation.NAMES)
        || !completeGroup(names, AgentToolNames.MEMORY_NAMES)
        || !connectionToolsValid(snapshot, names)
        || !Set.copyOf(ArtifactKind.CODES).containsAll(snapshot.artifactKinds())
        || (snapshot.artifactKinds().isEmpty()
            ? !disjoint(names, ARTIFACT)
            : !names.containsAll(ARTIFACT))
        || !sandboxMatch) {
      throw new IllegalStateException("Invalid task tool catalog");
    }
    return names;
  }

  private static boolean connectionToolsValid(CapabilitySnapshot snapshot, Set<String> names) {
    if (names.contains(AgentToolNames.REQUEST_MCP_ACCESS)) {
      return names.containsAll(READ) && names.containsAll(ACTION);
    }
    return !snapshot.mcpScopes().isEmpty() || disjoint(names, READ) && disjoint(names, ACTION);
  }

  private static void applyCurrentCatalog(
      CapabilitySnapshot snapshot, Set<String> mandatory, Set<String> allowed) {
    mandatory.add(AgentToolNames.OPEN_REFERENCE);
    mandatory.add(AgentToolNames.REVISE_DOCUMENT_CANDIDATE);
    mandatory.add(AgentToolNames.DISCARD_DOCUMENT_CANDIDATE);
    mandatory.add(ResultReadTool.NAME);
    if (snapshot.artifactKinds().isEmpty()) {
      allowed.remove(AgentToolNames.REVISE_DOCUMENT_ARTIFACT);
      allowed.remove(AgentToolNames.DISCARD_DOCUMENT_ARTIFACT);
    } else {
      mandatory.add(AgentToolNames.REVISE_DOCUMENT_ARTIFACT);
      mandatory.add(AgentToolNames.DISCARD_DOCUMENT_ARTIFACT);
    }
    if (snapshot.skills().isEmpty()) {
      allowed.remove(AgentToolNames.LOAD_SKILL_THROUGH_PATH);
    } else {
      mandatory.add(AgentToolNames.LOAD_SKILL_THROUGH_PATH);
    }
  }

  private static boolean completeGroup(Set<String> names, Set<String> group) {
    return disjoint(names, group) || names.containsAll(group);
  }

  private static boolean disjoint(Set<String> names, Set<String> group) {
    return Collections.disjoint(names, group);
  }
}
