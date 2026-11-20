package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import lombok.Builder;

/**
 * @param available         后端配置和存储是否就绪
 * @param missing           缺项名称，没有任何秘密值
 * @param maxInputAssets    最多选择的私有附件数
 * @param maxFileBytes      单文件字节上限
 * @param maxArtifactFiles  单作品文件上限
 * @param maxArtifactBytes  单作品总字节上限
 * @param maxOwnerSandboxes 本人活跃及未知运行槽上限
 * @param modelRequests     沙箱任务单预算轮次模型上限
 * @param toolCalls         沙箱任务单预算轮次工具上限
 * @param activeMillis      当前账号新预算轮次生效的主动执行毫秒
 * @param internetEnabled   当前账号E2B设置是否允许沙箱访问互联网
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record SandboxCapabilityView(
    boolean available,
    List<String> missing,
    int maxInputAssets,
    long maxFileBytes,
    int maxArtifactFiles,
    long maxArtifactBytes,
    int maxOwnerSandboxes,
    int modelRequests,
    int toolCalls,
    long activeMillis,
    boolean internetEnabled) {
  public SandboxCapabilityView {
    missing = List.copyOf(missing);
  }
}
