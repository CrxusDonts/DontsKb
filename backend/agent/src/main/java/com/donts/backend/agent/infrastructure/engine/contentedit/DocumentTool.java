package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.util.*;
import java.util.stream.Collectors;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 文档工具固定目录；只有最后一步请求正式批准。
 */
@Getter
@RequiredArgsConstructor
public enum DocumentTool {
  /**
   * 查询正文支持的结构和规则。
   */
  CAPABILITIES(AgentToolNames.GET_DOCUMENT_CAPABILITIES),
  /**
   * 读取当前文档的修订和块。
   */
  READ(AgentToolNames.READ_DOCUMENT_BLOCKS),
  /**
   * 生成新建候选，不请求批准。
   */
  CREATE(AgentToolNames.PREPARE_DOCUMENT_CREATE),
  /**
   * 生成修改候选，不请求批准。
   */
  EDIT(AgentToolNames.PREPARE_DOCUMENT_EDIT),
  /**
   * 读取已保存的候选，供模型检查。
   */
  INSPECT(AgentToolNames.INSPECT_DOCUMENT_CANDIDATE),
  /**
   * 唯一文章正式批准入口。
   */
  REQUEST(AgentToolNames.APPLY_DOCUMENT_CANDIDATE);

  /**
   * 文档工具目录；作品工具由 ArtifactTool 单独装配。
   */
  public static final Set<String> NAMES =
      Arrays.stream(values()).map(DocumentTool::getCode).collect(Collectors.toUnmodifiableSet());

  /**
   * 稳定工具名称。
   */
  private final String code;
}
