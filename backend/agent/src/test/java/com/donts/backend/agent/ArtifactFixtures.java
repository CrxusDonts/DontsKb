package com.donts.backend.agent;

import static org.mockito.Mockito.*;

import com.donts.backend.agent.infrastructure.engine.contentedit.*;
import io.agentscope.core.tool.*;
import java.util.Map;

/**
 * 供不调用作品工具的引擎单测使用的目录桩；作品执行另有测试。
 */
final class ArtifactFixtures {
  private ArtifactFixtures() {}

  static ArtifactTools tools() {
    ArtifactTools tools = mock(ArtifactTools.class);
    Toolkit toolkit = new Toolkit();
    for (ArtifactTool tool : ArtifactTool.values()) {
      toolkit.registerTool(
          new SchemaOnlyTool(
              tool.getCode(), tool.getDesc(), Map.of("type", "object", "properties", Map.of())));
    }
    when(tools.settlement(any()))
        .thenReturn(
            new com.donts.backend.agent.application.content.dto.CandidateSettlement("clear", null));
    when(tools.executionTool(any(), any(), anySet(), any()))
        .thenAnswer(
            invocation -> toolkit.getTool(((ArtifactTool) invocation.getArgument(3)).getCode()));
    return tools;
  }

  static org.springframework.beans.factory.ObjectProvider<
          com.donts.backend.asset.api.AssetUploadApi>
      uploads(com.donts.backend.asset.api.AssetUploadApi api) {
    var provider = mock(org.springframework.beans.factory.ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(api);
    return provider;
  }

  static org.springframework.beans.factory.ObjectProvider<com.donts.backend.asset.api.AssetApi>
      assets(com.donts.backend.asset.api.AssetApi api) {
    var provider = mock(org.springframework.beans.factory.ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(api);
    return provider;
  }
}
