package com.donts.backend.agent.application.content.artifact.dto;

import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import java.util.List;
import lombok.Builder;

/**
 * 向模型和客户端提供作品元数据，不包含执行身份或源码字节。
 *
 * @param artifactId              作品身份
 * @param artifactVersion         不可变版本
 * @param kind                    格式
 * @param status                  真实状态
 * @param sourceAssetId           私有完整源码
 * @param sourceHash              源摘要
 * @param pages                   全部真实PNG
 * @param warnings                校验限制
 * @param issues                  可修正诊断
 * @param rendererVersion         固定运行包
 * @param repairAttemptsRemaining 剩余版本预算
 */
@JsonInclude(Include.ALWAYS)
@Builder
public record ArtifactReport(
    String artifactId,
    int artifactVersion,
    String kind,
    String status,
    String sourceAssetId,
    String sourceHash,
    List<ArtifactPage> pages,
    List<MarkdownWarning> warnings,
    List<DraftIssue> issues,
    String rendererVersion,
    int repairAttemptsRemaining) {
  public static ArtifactReport of(DocumentArtifact artifact) {
    return ArtifactReport.builder()
        .artifactId(artifact.id())
        .artifactVersion(artifact.version())
        .kind(artifact.kind().getCode())
        .status(artifact.state().getCode())
        .sourceAssetId(artifact.sourceAssetId())
        .sourceHash(artifact.sourceHash())
        .pages(artifact.pages())
        .warnings(artifact.warnings())
        .issues(artifact.issues())
        .rendererVersion(artifact.rendererVersion())
        .repairAttemptsRemaining(Math.max(0, 3 - artifact.version()))
        .build();
  }
}
