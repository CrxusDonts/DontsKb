package com.donts.backend.agent.application.content.artifact.port;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;

/**
 * 固定版本、受限进程中的真实渲染，不接受任意脚本。
 */
public interface ArtifactRenderer {
  List<RenderedPage> render(ExecutionLease lease, ArtifactKind kind, ValidatedSource source);

  /** 当前任务是否具备远端 E2B 离线渲染能力（用于 HTML 视觉自检降级判定）。 */
  default boolean supportsHtmlRender(ExecutionLease lease) {
    return false;
  }
}
