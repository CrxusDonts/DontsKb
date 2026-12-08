package com.donts.backend.agent.application.capability;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.util.Collections;
import java.util.Set;

/** 根据 24 原语产品工具分组与服务能力校验任务冻结的工具和审批集合。 */
public final class TaskToolCatalog {
  /** 引擎可实现的全部 19 个非沙箱工具，由领域分组派生。 */
  public static final Set<String> NON_SANDBOX_TOOLS =
      AgentToolNames.union(
          AgentToolNames.CORE_NAMES,
          AgentToolNames.union(
              AgentToolNames.DIAGRAM_RENDER_NAMES,
              AgentToolNames.union(
                  AgentToolNames.WEB_NAMES,
                  AgentToolNames.union(
                      AgentToolNames.MCP_NAMES,
                      Set.of(AgentToolNames.LOAD_SKILL, AgentToolNames.MEMORY)))));

  /** 所有允许派发的 24 个固定原语工具。 */
  private static final Set<String> ALL_TOOLS =
      AgentToolNames.union(NON_SANDBOX_TOOLS, AgentToolNames.SANDBOX_NAMES);

  /** 兼容历史冻结快照仍可能引用的旧原语工具集合。 */
  private static final Set<String> LEGACY_ALLOWED_TOOLS = Set.of(AgentToolNames.CREATE_CAPTURE);

  private TaskToolCatalog() {}

  /**
   * 未在平台 24 原语目录（或历史兼容集）注册的协议名不能进入框架派发。
   *
   * @param name 工具协议名
   * @return 属于平台注册原语返回 true
   */
  public static boolean allows(String name) {
    return name != null && (ALL_TOOLS.contains(name) || LEGACY_ALLOWED_TOOLS.contains(name));
  }

  /**
   * 校验冻结能力快照中的工具名集合、审批集合与条件分组完整性。
   *
   * @param snapshot 准入时冻结的能力快照
   * @return 校验通过的工具名集合
   */
  public static Set<String> expected(CapabilitySnapshot snapshot) {
    Set<String> names = snapshot.toolNames();
    boolean hasSkills = !snapshot.skills().isEmpty();
    boolean mcpValid =
        completeGroup(names, AgentToolNames.MCP_NAMES)
            && (snapshot.mcpScopes().isEmpty() || names.containsAll(AgentToolNames.MCP_NAMES));
    if (!ALL_TOOLS.containsAll(names)
        || !names.containsAll(AgentToolNames.MANDATORY_CORE_NAMES)
        || !AgentToolNames.approvalsFor(names).equals(snapshot.askToolNames())
        || !completeGroup(names, AgentToolNames.WEB_NAMES)
        || !mcpValid
        || !ArtifactKind.CODES.containsAll(snapshot.artifactKinds())
        || !matchesCapability(
            names, AgentToolNames.DIAGRAM_RENDER_NAMES, !snapshot.artifactKinds().isEmpty())
        || !matchesCapability(names, AgentToolNames.SANDBOX_NAMES, snapshot.sandboxEnabled())
        || names.contains(AgentToolNames.LOAD_SKILL) != hasSkills) {
      throw new IllegalStateException("Invalid task tool catalog");
    }
    return names;
  }

  private static boolean matchesCapability(Set<String> names, Set<String> group, boolean enabled) {
    return enabled ? names.containsAll(group) : Collections.disjoint(names, group);
  }

  private static boolean completeGroup(Set<String> names, Set<String> group) {
    return Collections.disjoint(names, group) || names.containsAll(group);
  }
}
