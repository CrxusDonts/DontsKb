package com.donts.backend.agent.application.material.dto;

import com.donts.backend.agent.domain.task.model.TaskSubmission;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import lombok.Builder;

/**
 * 不可变材料来源与读取进度的公开元数据。
 *
 * @param id 当前任务内的冻结材料标识
 * @param documentId 来源知识文档标识，非文档来源时为 null
 * @param title 供用户阅读的标题
 * @param revision 冻结时的来源修订号
 * @param sha256 冻结正文 UTF-8 字节的 SHA-256 摘要
 * @param characters 冻结正文的 UTF-16 单位数
 * @param readCharacters 已记录的连续读取范围终点，单位为 UTF-16
 * @param byteSize 冻结正文的 UTF-8 字节数
 * @param captureId 来源收集条目标识，其他来源为 null
 * @param externalSource 外部材料的来源说明，非外部来源为 null
 * @param sourceUrl 外部网页、搜索结果或链接卡片的原始公开 URL，无外部链接时为 null
 * @param card 后端构造的统一展示卡片契约，历史旧行未生成时为 null
 */
@JsonInclude(Include.ALWAYS)
@Builder
public record MaterialView(
    String id,
    String documentId,
    String title,
    long revision,
    String sha256,
    int characters,
    int readCharacters,
    int byteSize,
    String captureId,
    String externalSource,
    String sourceUrl,
    MaterialCard card) {
  /** 来自收集条目的冻结材料来源标识前缀。 */
  public static final String CAPTURE_PREFIX = TaskSubmission.CAPTURE_PREFIX;

  /** 来自外部工具或网络的冻结材料来源标识前缀。 */
  public static final String EXTERNAL_PREFIX = "external:";

  /** 来自文档单块读取的冻结材料来源标识前缀。 */
  public static final String DOCUMENT_BLOCK_PREFIX = "document-block:";

  public MaterialView {
    if ((sourceUrl == null || sourceUrl.isBlank()) && card != null && card.url() != null) {
      sourceUrl = card.url();
    } else if (sourceUrl != null && sourceUrl.isBlank()) {
      sourceUrl = null;
    }
  }

  /**
   * 构造材料在本任务内的唯一来源键。
   *
   * @return 来源键
   */
  public String sourceId() {
    if (externalSource != null) {
      return EXTERNAL_PREFIX + id;
    }
    return captureId == null ? documentId : CAPTURE_PREFIX + captureId;
  }
}
