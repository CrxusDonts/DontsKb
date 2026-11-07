package com.donts.backend.capture.infrastructure.persistence.workflow;

import com.donts.backend.capture.application.workflow.CaptureWorkflowStore;
import com.donts.backend.capture.application.workflow.dto.BatchReceipt;
import com.donts.backend.capture.application.workflow.dto.ConfirmationReceipt;
import com.donts.backend.capture.application.workflow.dto.PreviewResponse;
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
    return row == null
        ? Optional.empty()
        : Optional.of(
            new StoredPreview(
                row.requestHash(), JsonUtils.fromJson(row.payloadJson(), PreviewResponse.class)));
  }

  @Override
  public void insertPreview(
      String ownerId, String operationId, String requestHash, PreviewResponse preview) {
    mapper.insertPreview(
        ownerId, operationId, requestHash, JsonUtils.toJson(preview), preview.expiresAt());
  }

  @Override
  public Optional<ConfirmationReplay> findConfirmation(String ownerId, String operationId) {
    CaptureWorkflowRow row = mapper.findReceipt(ownerId, operationId, "document");
    return row == null
        ? Optional.empty()
        : Optional.of(
            new ConfirmationReplay(
                row.requestHash(),
                JsonUtils.fromJson(row.payloadJson(), ConfirmationReceipt.class)));
  }

  @Override
  public void recordConfirmation(
      String ownerId, String operationId, String digest, ConfirmationReceipt receipt) {
    mapper.insertReceipt(
        ownerId, operationId, "document", digest, receipt.documentId(), JsonUtils.toJson(receipt));
  }

  @Override
  public Optional<BatchReplay> findBatch(String ownerId, String operationId) {
    CaptureWorkflowRow row = mapper.findReceipt(ownerId, operationId, "batch");
    return row == null
        ? Optional.empty()
        : Optional.of(
            new BatchReplay(
                row.requestHash(), JsonUtils.fromJson(row.payloadJson(), BatchReceipt.class)));
  }

  @Override
  public void recordBatch(
      String ownerId, String operationId, String requestHash, BatchReceipt receipt) {
    mapper.insertReceipt(
        ownerId, operationId, "batch", requestHash, null, JsonUtils.toJson(receipt));
  }
}
