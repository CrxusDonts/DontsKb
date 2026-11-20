package com.donts.backend.capture.infrastructure.persistence;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class CaptureRow {
  /**
   * 卡片主键。
   */
  private String id;

  /**
   * 可信账号归属。
   */
  private String ownerId;

  /**
   * 材料分类的稳定编码。
   */
  private String kind;

  /**
   * 收集入口的稳定编码。
   */
  private String source;

  /**
   * 不可变原始输入。
   */
  private String rawText;

  /**
   * 不可变原始来源，允许为空。
   */
  private String sourceUrl;

  /**
   * 来源站点的派生投影，只供搜索，不替代原始来源。
   */
  private String sourceHostname;

  /**
   * 用户标题，允许为空。
   */
  private String userTitle;

  /**
   * 用户备注，允许为空。
   */
  private String note;

  /**
   * 整理状态编码。
   */
  private String organizationState;

  /**
   * 归档前状态编码，非归档时为空。
   */
  private String archivedFrom;

  /**
   * 卡片修订，至少为一。
   */
  private long revision;

  /**
   * 回收时刻，未回收为空。
   */
  private Instant trashedAt;

  /**
   * 创建时刻。
   */
  private Instant createdAt;

  /**
   * 用户修改时刻。
   */
  private Instant updatedAt;

  /**
   * 同查询聚合出的有序资源标识 JSON 数组，非独立权威副本。
   */
  private String assetIdsJson;

  /**
   * 同查询聚合出的页面关联标识 JSON 数组。
   */
  private String documentIdsJson;

  /**
   * 同查询聚合出的有序标签名称 JSON 数组。
   */
  private String tagsJson;
}
