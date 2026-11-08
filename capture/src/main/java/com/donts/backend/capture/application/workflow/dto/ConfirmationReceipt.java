package com.donts.backend.capture.application.workflow.dto;

import java.util.List;

/**
 * 创建或追加知识页面及卡片关联共同成功后的原始回执。
 *
 * @param documentId 已写入页面
 * @param revision   页面成功写入后的修订
 * @param items      本次材料卡片的新修订，顺序与预览一致
 */
public record ConfirmationReceipt(String documentId, long revision, List<CaptureChange> items) {
  public ConfirmationReceipt {
    items = List.copyOf(items);
  }
}
