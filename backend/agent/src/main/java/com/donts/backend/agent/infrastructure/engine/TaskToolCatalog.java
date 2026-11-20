package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import java.util.HashSet;
import java.util.Set;

/** 校验受理快照的完整工具集合和审批角色，不从当前配置补充权限。 */
public final class TaskToolCatalog {
  /** 可选连接查询组。 */
  private static final Set<String> READ = Set.of(McpTools.LIST, McpTools.QUERY);

  /** 可选外部操作组。 */
  private static final Set<String> ACTION = Set.of(McpActionTools.LIST, McpActionTools.PREPARE);

  /** 可选作品准备组。 */
  private static final Set<String> ARTIFACT =
      Set.of("prepare_document_artifact", "inspect_document_artifact");

  /** 框架个人技能加载器。 */
  private static final String LOAD_SKILL = "load_skill_through_path";

  /** v2 候选修正工具名。 */
  private static final String REVISE_CANDIDATE = "revise_document_candidate";

  /** v2 作品修正工具名。 */
  private static final String REVISE_ARTIFACT = "revise_document_artifact";

  /** 新任务可显式放弃候选或作品。 */
  private static final String DISCARD_CANDIDATE = "discard_document_candidate";

  /** 放弃作品需要作品能力。 */
  private static final String DISCARD_ARTIFACT = "discard_document_artifact";

  /** 增量引入的工作台、材料同步与图片自检沙箱工具（旧快照可不含）。 */
  private static final Set<String> OPTIONAL_SANDBOX =
      Set.of(
          AgentTool.PUBLISH_WORKSPACE_OUTPUT.getCode(),
          AgentTool.SYNC_MATERIALS_TO_SANDBOX.getCode(),
          AgentTool.INSPECT_SANDBOX_IMAGE.getCode());

  private TaskToolCatalog() {}

  public static Set<String> expected(CapabilitySnapshot snapshot) {
    Set<String> names = snapshot.toolNames();
    Set<String> mandatory = new HashSet<>(AgentToolCatalog.CORE_NAMES);
    mandatory.removeAll(READ);
    mandatory.removeAll(ACTION);
    mandatory.removeAll(ARTIFACT);
    Set<String> allowed = new HashSet<>(AgentToolCatalog.ALL_NAMES);
    applyCurrentCatalog(snapshot, mandatory, allowed);
    allowed.addAll(AgentToolCatalog.SANDBOX_NAMES);
    Set<String> asks = new HashSet<>(names);
    asks.retainAll(AgentToolCatalog.WRITES);
    Set<String> sandbox = new HashSet<>(AgentToolCatalog.SANDBOX_NAMES);
    if (snapshot.skills().isEmpty()) {
      sandbox.remove(LOAD_SKILL);
    }
    Set<String> sandboxRequired = new HashSet<>(sandbox);
    sandboxRequired.removeAll(OPTIONAL_SANDBOX);
    Set<String> sandboxActual = new HashSet<>(names);
    sandboxActual.retainAll(AgentToolCatalog.SANDBOX_NAMES);
    if (!allowed.containsAll(names)
        || !names.containsAll(mandatory)
        || !asks.equals(snapshot.askToolNames())
        || !completeGroup(names, READ)
        || !completeGroup(names, ACTION)
        || !completeGroup(names, TavilyOperation.NAMES)
        || (snapshot.mcpScopes().isEmpty() && (!disjoint(names, READ) || !disjoint(names, ACTION)))
        || !Set.copyOf(ArtifactKind.CODES).containsAll(snapshot.artifactKinds())
        || (snapshot.artifactKinds().isEmpty()
            ? !disjoint(names, ARTIFACT)
            : !names.containsAll(ARTIFACT))
        || (snapshot.sandboxEnabled()
            ? (!sandbox.containsAll(sandboxActual) || !sandboxActual.containsAll(sandboxRequired))
            : !sandboxActual.isEmpty())
        || (!snapshot.sandboxEnabled() && !snapshot.skills().isEmpty())) {
      throw new IllegalStateException("Invalid task tool catalog");
    }
    return names;
  }

  private static void applyCurrentCatalog(
      CapabilitySnapshot snapshot, Set<String> mandatory, Set<String> allowed) {
    mandatory.add(REVISE_CANDIDATE);
    mandatory.add(DISCARD_CANDIDATE);
    mandatory.add(com.donts.backend.agent.infrastructure.engine.context.ResultReadTool.NAME);
    if (snapshot.artifactKinds().isEmpty()) {
      allowed.remove(REVISE_ARTIFACT);
      allowed.remove(DISCARD_ARTIFACT);
    } else {
      mandatory.add(REVISE_ARTIFACT);
      mandatory.add(DISCARD_ARTIFACT);
    }
  }

  private static boolean completeGroup(Set<String> names, Set<String> group) {
    return disjoint(names, group) || names.containsAll(group);
  }

  private static boolean disjoint(Set<String> names, Set<String> group) {
    return java.util.Collections.disjoint(names, group);
  }
}
