package com.donts.backend.agent.application.codeartifact.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * @param id              草稿标识
 * @param ownerId         可信归属
 * @param taskId          来源任务，不是作品所有权
 * @param conversationId  来源会话
 * @param runId           准备运行
 * @param goalRevision    冻结目标修订
 * @param artifactId      独立作品
 * @param version         单调版本
 * @param baseVersion     发布CAS基线
 * @param manifest        原始不可变清单
 * @param manifestHash    规范化指纹
 * @param files           已核实文件
 * @param state           preparing/published/conflict/invalidated
 * @param executionStatus 最后执行命令状态，不代表目标质量
 * @param receipt         正式发布回执
 * @param createdAt       预留时刻
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactVersion(
    String id,
    String ownerId,
    String taskId,
    String conversationId,
    String runId,
    long goalRevision,
    String artifactId,
    int version,
    int baseVersion,
    CodeArtifactManifest manifest,
    String manifestHash,
    List<CodeArtifactFile> files,
    String state,
    String executionStatus,
    CodeArtifactReceipt receipt,
    Instant createdAt) {
  public CodeArtifactVersion {
    files = List.copyOf(files);
  }
}
