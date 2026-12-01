package com.donts.backend.agent.application.capability;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.tavily.dto.TavilyOperation;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/** 根据产品工具分组与服务能力校验任务冻结的工具和审批角色。 */
public final class TaskToolCatalog {
  /** 引擎可实现的全部非沙箱工具，由领域分组和供应方目录派生。 */
  public static final Set<String> NON_SANDBOX_TOOLS =
      AgentToolNames.union(
          AgentToolNames.STANDARD_NAMES,
          AgentToolNames.union(
              TavilyOperation.NAMES, Set.of(AgentToolNames.LOAD_SKILL_THROUGH_PATH)));

  /** 所有允许派发的固定工具。 */
  private static final Set<String> ALL_TOOLS =
      AgentToolNames.union(NON_SANDBOX_TOOLS, AgentToolNames.SANDBOX_NAMES);

  private TaskToolCatalog() {}

  /** 未在平台注册的协议名不能进入框架派发。 */
  public static boolean allows(String name) {
    return name != null && ALL_TOOLS.contains(name);
  }

  /**
   * 校验冻结能力快照中的工具名集合、审批集合与分组完整性。
   *
   * @param snapshot 准入时冻结的能力快照
   * @return 校验通过的工具名集合
   */
  public static Set<String> expected(CapabilitySnapshot snapshot) {
    // 核心与修正工具必选，连接、作品由任务冻结的能力决定。
    Set<String> names = snapshot.toolNames();
    Set<String> mandatory = new HashSet<>(AgentToolNames.CORE_NAMES);
    mandatory.addAll(AgentToolNames.REFINEMENT_NAMES);
    mandatory.removeAll(AgentToolNames.MCP_READ_NAMES);
    mandatory.removeAll(AgentToolNames.MCP_ACTION_NAMES);
    mandatory.removeAll(AgentToolNames.DOCUMENT_ARTIFACT_NAMES);

    // 沙箱、作品和技能与配置严格匹配，网络、记忆和连接能力须成组出现。
    boolean hasSkills = !snapshot.skills().isEmpty();
    if (!ALL_TOOLS.containsAll(names)
        || !names.containsAll(mandatory)
        || !AgentToolNames.approvalsFor(names).equals(snapshot.askToolNames())
        || !completeGroup(names, AgentToolNames.MCP_READ_NAMES)
        || !completeGroup(names, AgentToolNames.MCP_ACTION_NAMES)
        || !completeGroup(names, TavilyOperation.NAMES)
        || !completeGroup(names, AgentToolNames.MEMORY_NAMES)
        || !connectionToolsValid(snapshot, names)
        || !ArtifactKind.CODES.containsAll(snapshot.artifactKinds())
        || !matchesCapability(
            names, AgentToolNames.DOCUMENT_ARTIFACT_NAMES, !snapshot.artifactKinds().isEmpty())
        || !matchesCapability(names, AgentToolNames.SANDBOX_NAMES, snapshot.sandboxEnabled())
        || names.contains(AgentToolNames.LOAD_SKILL_THROUGH_PATH) != hasSkills) {
      throw new IllegalStateException("Invalid task tool catalog");
    }
    return names;
  }

  private static boolean connectionToolsValid(CapabilitySnapshot snapshot, Set<String> names) {
    if (names.contains(AgentToolNames.REQUEST_MCP_ACCESS)) {
      return names.containsAll(AgentToolNames.MCP_READ_NAMES)
          && names.containsAll(AgentToolNames.MCP_ACTION_NAMES);
    }
    return !snapshot.mcpScopes().isEmpty()
        || Collections.disjoint(names, AgentToolNames.MCP_READ_NAMES)
            && Collections.disjoint(names, AgentToolNames.MCP_ACTION_NAMES);
  }

  private static boolean matchesCapability(Set<String> names, Set<String> group, boolean enabled) {
    return enabled ? names.containsAll(group) : Collections.disjoint(names, group);
  }

  private static boolean completeGroup(Set<String> names, Set<String> group) {
    return Collections.disjoint(names, group) || names.containsAll(group);
  }
}
