package com.donts.backend.agent.application.content.artifact.port;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;

/**
 * 固定版本、受限进程中的真实渲染，不接受任意脚本。
 */
public interface ArtifactRenderer {
  List<RenderedPage> render(ExecutionLease lease, ArtifactKind kind, ValidatedSource source);
}
