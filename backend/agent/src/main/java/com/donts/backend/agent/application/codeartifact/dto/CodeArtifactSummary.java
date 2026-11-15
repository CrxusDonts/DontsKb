package com.donts.backend.agent.application.codeartifact.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import lombok.Builder;

/**
 * @param artifactId      作品标识，不以来源会话作为所有权
 * @param version         固定不可变版本
 * @param title           版本标题
 * @param entrypoint      工作区入口
 * @param runtime         Python或Node运行时
 * @param executionStatus 真实命令退出状态，不代表目标质量
 * @param files           私有assetId及有界文件元数据，无对象键
 * @param receipt         正式产品发布回执
 */
@Builder
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactSummary(
    String artifactId,
    int version,
    String title,
    String entrypoint,
    String runtime,
    String executionStatus,
    List<CodeArtifactFile> files,
    CodeArtifactReceipt receipt) {
  public CodeArtifactSummary {
    files = List.copyOf(files);
  }

  public static CodeArtifactSummary of(CodeArtifactVersion version) {
    return CodeArtifactSummary.builder()
        .artifactId(version.artifactId())
        .version(version.version())
        .title(version.manifest().title())
        .entrypoint(version.manifest().entrypoint())
        .runtime(version.manifest().runtime())
        .executionStatus(version.executionStatus())
        .files(version.files())
        .receipt(version.receipt())
        .build();
  }
}
