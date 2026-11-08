package com.donts.backend.capture.application.workflow;

import com.donts.backend.capture.application.workflow.dto.BatchReceipt;
import com.donts.backend.capture.application.workflow.dto.ConfirmationReceipt;
import com.donts.backend.capture.application.workflow.dto.PreviewResponse;
import java.util.Optional;

/**
 * 冻结预览与不可变成功回执的外部存储边界；成功回执独立于预览有效期保存。
 */
public interface CaptureWorkflowStore {
  Optional<StoredPreview> findPreview(String ownerId, String operationId);

  void insertPreview(
      String ownerId, String operationId, String requestHash, PreviewResponse preview);

  Optional<ConfirmationReplay> findConfirmation(String ownerId, String operationId);

  void recordConfirmation(
      String ownerId, String operationId, String digest, ConfirmationReceipt receipt);

  Optional<BatchReplay> findBatch(String ownerId, String operationId);

  void recordBatch(String ownerId, String operationId, String requestHash, BatchReceipt receipt);

  /**
   * 已冻结预览的读取结果。
   *
   * @param requestHash 初始意图的规范化指纹
   * @param preview     首次创建的预览，不随当前材料重算
   */
  record StoredPreview(String requestHash, PreviewResponse preview) {}

  /**
   * 已确认页面写入的原始回执。
   *
   * @param digest  原确认请求的摘要
   * @param receipt 成功结果
   */
  record ConfirmationReplay(String digest, ConfirmationReceipt receipt) {}

  /**
   * 已成功批处理的原始回执。
   *
   * @param requestHash 原批处理输入摘要
   * @param receipt     成功结果
   */
  record BatchReplay(String requestHash, BatchReceipt receipt) {}
}
