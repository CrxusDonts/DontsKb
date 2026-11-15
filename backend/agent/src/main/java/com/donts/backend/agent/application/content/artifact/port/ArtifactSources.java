package com.donts.backend.agent.application.content.artifact.port;

import com.donts.backend.agent.application.content.artifact.dto.*;

/**
 * 固定作品格式准备；结构校验不能替代真正渲染或产品批准。
 */
public interface ArtifactSources {
  ValidatedSource validate(ArtifactKind kind, String source, boolean externalResources);
}
