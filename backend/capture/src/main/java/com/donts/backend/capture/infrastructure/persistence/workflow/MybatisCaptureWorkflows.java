package com.donts.backend.capture.infrastructure.persistence.workflow;

import com.donts.backend.capture.application.workflow.dto.BatchReceipt;
import com.donts.backend.capture.application.workflow.dto.ConfirmationReceipt;
import com.donts.backend.capture.application.workflow.dto.PreviewResponse;
import com.donts.backend.capture.application.workflow.port.CaptureWorkflowStore;
import com.donts.backend.capture.domain.workflow.model.WorkflowReceiptKind;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisCaptureWorkflows implements CaptureWorkflowStore {
  /**
   * 预览及独立成功回执的实际数据库映射。
   */
  private final CaptureWorkflowMapper mapper;

  @Override
  public Optional<StoredPreview> findPreview(String ownerId, String operationId) {
    CaptureWorkflowRow row = mapper.findPreview(ownerId, operationId);
    if (row == null) {
      return Optional.empty();
    }
    PreviewResponse preview = JsonUtils.fromJson(row.payloadJson(), PreviewResponse.class);
    return Optional.of(new StoredPreview(row.requestHash(), preview));
  }

  @Override
  public void insertPreview(
      String ownerId, String operationId, String requestHash, PreviewResponse preview) {
    String payload = JsonUtils.toJson(preview);
    mapper.insertPreview(ownerId, operationId, requestHash, payload, preview.expiresAt());
  }

  @Override
  public Optional<ConfirmationReplay> findConfirmation(String ownerId, String operationId) {
    CaptureWorkflowRow row =
        mapper.findReceipt(ownerId, operationId, WorkflowReceiptKind.DOCUMENT.getCode());
    if (row == null) {
      return Optional.empty();
    }
    ConfirmationReceipt receipt = JsonUtils.fromJson(row.payloadJson(), ConfirmationReceipt.class);
    return Optional.of(new ConfirmationReplay(row.requestHash(), receipt));
  }

  @Override
  public void recordConfirmation(
      String ownerId, String operationId, String digest, ConfirmationReceipt receipt) {
    String payload = JsonUtils.toJson(receipt);
    mapper.insertReceipt(
        ownerId,
        operationId,
        WorkflowReceiptKind.DOCUMENT.getCode(),
        digest,
        receipt.documentId(),
        payload);
  }

  @Override
  public Optional<BatchReplay> findBatch(String ownerId, String operationId) {
    CaptureWorkflowRow row =
        mapper.findReceipt(ownerId, operationId, WorkflowReceiptKind.BATCH.getCode());
    if (row == null) {
      return Optional.empty();
    }
    BatchReceipt receipt = JsonUtils.fromJson(row.payloadJson(), BatchReceipt.class);
    return Optional.of(new BatchReplay(row.requestHash(), receipt));
  }

  @Override
  public void recordBatch(
      String ownerId, String operationId, String requestHash, BatchReceipt receipt) {
    String payload = JsonUtils.toJson(receipt);
    mapper.insertReceipt(
        ownerId, operationId, WorkflowReceiptKind.BATCH.getCode(), requestHash, null, payload);
  }
}
