package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.DelegatedTaskMaterialView;
import lombok.Builder;

/**
 * 派生子任务步骤关联冻结材料的持久化行投影。
 *
 * @param id 冻结材料 UUID 标识
 * @param title 材料标题
 * @param documentId 知识文档 UUID，可为空
 * @param captureId 收集条目 UUID，可为空
 * @param revision 冻结修订号
 * @param characters 材料字符数
 */
@Builder
public record DelegatedTaskMaterialRow(
    String id, String title, String documentId, String captureId, long revision, int characters) {

  /**
   * 映射为公开详情接口使用的冻结材料摘要视图。
   *
   * @return 关联冻结材料视图
   */
  DelegatedTaskMaterialView view() {
    return DelegatedTaskMaterialView.builder()
        .id(id)
        .title(title)
        .documentId(documentId)
        .captureId(captureId)
        .revision(revision)
        .characters(characters)
        .build();
  }
}
