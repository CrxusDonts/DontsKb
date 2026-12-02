package com.donts.backend.agent.application.content.artifact.dto;

import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.util.*;
import lombok.Builder;

/**
 * 作品不可变版本及当前进度，源码字节只存私有资产。
 *
 * @param id                作品身份
 * @param ownerId           可信归属
 * @param taskId            当前任务
 * @param goalRevision      目标修订
 * @param version           版本
 * @param callId            原工具调用
 * @param inputHash         原调用指纹
 * @param runId             持久执行身份
 * @param fencing           租约令牌
 * @param kind              作品种类
 * @param state             实际状态
 * @param sourceAssetId     私有完整源
 * @param sourceHash        源摘要
 * @param pages             全部PNG
 * @param node              真实原生插入块模板
 * @param warnings          校验限制
 * @param issues            可定位错误
 * @param reservedBytes     持久保留材料预算
 * @param rendererVersion   固定运行版本
 * @param requestHash       不含重放CAS字段的完整源/声明指纹
 * @param callHashes        有界调用重放指纹
 * @param transientAttempts 同版本临时恢复次数
 * @param uploadStarted     是否已进入不可确定上传阶段，恢复时不得释放其预算
 * @param sourceOrigin     局部编辑的冻结原块
 * @param abandonReason     显式放弃时保存的说明
 */
@Builder(toBuilder = true)
public record DocumentArtifact(
    String id,
    String ownerId,
    String taskId,
    long goalRevision,
    int version,
    String callId,
    String inputHash,
    String runId,
    long fencing,
    ArtifactKind kind,
    ArtifactState state,
    String sourceAssetId,
    String sourceHash,
    List<ArtifactPage> pages,
    Map<String, Object> node,
    List<MarkdownWarning> warnings,
    List<DraftIssue> issues,
    long reservedBytes,
    String rendererVersion,
    String requestHash,
    Map<String, String> callHashes,
    int transientAttempts,
    boolean uploadStarted,
    String abandonReason,
    ArtifactOrigin sourceOrigin) {
  public DocumentArtifact {
    callHashes =
        callHashes == null
            ? (callId == null ? Map.of() : Map.of(callId, inputHash))
            : Map.copyOf(callHashes);
    pages = pages == null ? List.of() : List.copyOf(pages);
    warnings = warnings == null ? List.of() : List.copyOf(warnings);
    issues = issues == null ? List.of() : List.copyOf(issues);
    node = node == null ? null : Map.copyOf(node);
  }

  @Override
  public String toString() {
    return "DocumentArtifact[id=" + id + ",state=" + state + ",source=REDACTED]";
  }

  /**
   * 不记录私有源码的命名构造器。
   */
  public static class DocumentArtifactBuilder {
    @Override
    public String toString() {
      return "DocumentArtifactBuilder[source=REDACTED]";
    }
  }
}
