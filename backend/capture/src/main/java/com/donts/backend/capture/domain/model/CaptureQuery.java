package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 列表的实际筛选与分页范围，所有筛选同时参与总数和数据查询。
 *
 * @param organizationState 整理状态，null 表示全部
 * @param trashed           是否只查询回收站
 * @param kind              材料类型，null 表示全部
 * @param source            收集入口，null 表示全部
 * @param tag               可选的精确标签筛选（忽略大小写），null 表示不筛选
 * @param q                 字面子串查询，空字符串表示不筛选
 * @param page              从 1 开始的页码
 * @param pageSize          每页 1..50 条
 */
public record CaptureQuery(
    OrganizationState organizationState,
    boolean trashed,
    CaptureKind kind,
    CaptureSource source,
    String tag,
    String q,
    int page,
    int pageSize) {
  public CaptureQuery(
      OrganizationState organizationState,
      boolean trashed,
      CaptureKind kind,
      CaptureSource source,
      String q,
      int page,
      int pageSize) {
    this(organizationState, trashed, kind, source, null, q, page, pageSize);
  }

  public CaptureQuery {
    tag = tag == null || tag.strip().isEmpty() ? null : CaptureInput.normalizeTag(tag);
    q = q == null ? "" : q.strip();
    CaptureInput.text(q, 200);
    if (page < 1 || page > 1_000_000 || pageSize < 1 || pageSize > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public long offset() {
    return (long) (page - 1) * pageSize;
  }
}
