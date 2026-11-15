package com.donts.backend.knowledge.application.importexport.dto;

import com.donts.backend.knowledge.domain.importexport.model.ImportOperation;
import com.donts.backend.knowledge.domain.importexport.model.ImportOperation.ImportedDocument;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.ImportState;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * HTTP与持久化共用的显式JSON收据；领域枚举只在此边界转换为稳定小写编码。
 *
 * @param operationId      客户端操作标识
 * @param digest           原始输入摘要
 * @param state            uploading、failed或completed
 * @param uploadedAssetIds 全部已确认上传的资源标识
 * @param documents        仅完成后存在的新页面
 * @param warnings         转换告警
 * @param createdAt        操作登记时刻
 */
@Builder
public record ImportReceipt(
    String operationId,
    String digest,
    String state,
    List<String> uploadedAssetIds,
    List<ImportedDocument> documents,
    List<ImportPlan.Warning> warnings,
    Instant createdAt) {
  public ImportReceipt {
    uploadedAssetIds = List.copyOf(uploadedAssetIds);
    documents = List.copyOf(documents);
    warnings = List.copyOf(warnings);
  }

  public static ImportReceipt from(ImportOperation operation) {
    return ImportReceipt.builder()
        .operationId(operation.operationId())
        .digest(operation.digest())
        .state(operation.state().getCode())
        .uploadedAssetIds(operation.uploadedAssetIds())
        .documents(operation.documents())
        .warnings(operation.warnings())
        .createdAt(operation.createdAt())
        .build();
  }

  public ImportOperation toOperation() {
    return new ImportOperation(
        operationId,
        digest,
        ImportState.fromCode(state),
        uploadedAssetIds,
        documents,
        warnings,
        createdAt);
  }
}
