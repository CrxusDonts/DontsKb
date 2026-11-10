package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpTools;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import java.util.Set;

/** 通用 Agent 的固定工具目录；新工具须同时接入装配、权限与产品审批边界。 */
public final class AgentToolCatalog {
  /** 写入仅准备不可变提案，由产品确认或已有收集授权决定是否生效。 */
  public static final Set<String> WRITES =
      Set.of(EditTools.PREPARE, EditTools.CREATE, CaptureTools.CREATE, McpActionTools.PREPARE);

  /** 当前已实现的全部通用工具，不包含研究计划或宿主能力。 */
  public static final Set<String> NAMES =
      Set.of(
          KnowledgeTools.SEARCH,
          KnowledgeTools.READ,
          EditTools.READ,
          EditTools.PREPARE,
          EditTools.CREATE,
          CaptureTools.READ,
          CaptureTools.CREATE,
          McpTools.LIST,
          McpTools.QUERY,
          McpActionTools.LIST,
          McpActionTools.PREPARE);

  private AgentToolCatalog() {}
}
