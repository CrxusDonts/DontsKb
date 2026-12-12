package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 收集箱列表游标分页查询参数。
 *
 * @param view   列表视图（all / recent / pinned / archived / trashed / random）
 * @param kind   可选卡片类型过滤
 * @param tag    可选标签精确筛选（忽略大小写）
 * @param q      可选字面关键字搜索
 * @param cursor 可选不透明分页游标
 * @param limit  单页数量上限（1..50）
 */
public record CaptureListQuery(
    CaptureViewType view, CaptureKind kind, String tag, String q, String cursor, int limit) {
  public CaptureListQuery {
    view = view == null ? CaptureViewType.ALL : view;
    tag = tag == null || tag.strip().isEmpty() ? null : CaptureValidation.normalizeTag(tag);
    q = q == null ? "" : q.strip();
    CaptureValidation.text(q, 200);
    cursor = cursor == null || cursor.strip().isEmpty() ? null : cursor.strip();
    if (limit < 1 || limit > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (view == CaptureViewType.RANDOM && cursor != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
