package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.domain.task.model.AgentToolNames;
import lombok.*;

/**
 * 固定作品工具，不能请求任意JS、路径或网络URL。
 */
@Getter
@RequiredArgsConstructor
public enum ArtifactTool {
  /**
   * 读取文章特殊块的完整源码。
   */
  SOURCE(AgentToolNames.READ_BLOCK_SOURCE),
  /**
   * 只准备作品不改文章。
   */
  PREPARE(AgentToolNames.PREPARE_DOCUMENT_ARTIFACT),
  /**
   * 核对已保存报告和源码。
   */
  INSPECT(AgentToolNames.INSPECT_DOCUMENT_ARTIFACT);

  /**
   * 协议名。
   */
  private final String code;
}
