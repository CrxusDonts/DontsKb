package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.EditSegment;
import java.util.List;

/** 当前任务目标下，恢复文章编辑所需的写入与候选证据。
 * @param saved 各文章最近一次正式写入
 * @param prepared 可复用的已准备候选
 */
public record EditCheckpoint(List<Saved> saved, List<ReviewableEdit> prepared) {
  /** 不包含正文或完整变更列表，按修订读取最新块。
   * @param documentId 已保存的文章标识
   * @param revision 保存后的修订
   * @param operationId 写入回执标识
   * @param changedBlockIds 回执中前八个变化块标识
   * @param segment 已保存段的说明与下一段意图
   */
  public record Saved(
      String documentId,
      long revision,
      String operationId,
      List<String> changedBlockIds,
      EditSegment segment) {}

  public boolean hasEdits() {
    return !saved.isEmpty() || !prepared.isEmpty();
  }

  public long resumeRevision(String documentId, long initialRevision) {
    return saved.stream()
        .filter(entry -> entry.documentId().equals(documentId) && entry.segment() != null)
        .mapToLong(Saved::revision)
        .max()
        .orElse(initialRevision);
  }
}
