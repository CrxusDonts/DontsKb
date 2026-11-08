package com.donts.backend.knowledge.domain.importexport.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * 可查询的导入收据；失败不会掩盖已上传但未绑定的资源。
 *
 * @param operationId      客户端唯一操作UUID
 * @param digest           原始输入摘要
 * @param state            上传中、失败或已完成的业务状态
 * @param uploadedAssetIds 本操作已经确认上传的归属资源
 * @param documents        只有整批提交后才返回新页面
 * @param warnings         本次转换告警
 * @param createdAt        操作登记时间
 */
public record ImportOperation(
    String operationId,
    String digest,
    ImportState state,
    List<String> uploadedAssetIds,
    List<ImportedDocument> documents,
    List<ImportPlan.Warning> warnings,
    Instant createdAt) {
  public ImportOperation {
    uploadedAssetIds = List.copyOf(uploadedAssetIds);
    documents = List.copyOf(documents);
    warnings = List.copyOf(warnings);
    if (state == null
        || (state == ImportState.COMPLETED && documents.isEmpty())
        || (state != ImportState.COMPLETED && !documents.isEmpty())) {
      throw ExchangeLimits.invalid();
    }
  }

  public static ImportOperation start(
      String operationId, String digest, List<ImportPlan.Warning> warnings, Instant createdAt) {
    return new ImportOperation(
        operationId, digest, ImportState.UPLOADING, List.of(), List.of(), warnings, createdAt);
  }

  public ImportOperation progress(List<String> uploaded) {
    requireUploading();
    return new ImportOperation(
        operationId,
        digest,
        ImportState.UPLOADING,
        mergeUploaded(uploaded),
        List.of(),
        warnings,
        createdAt);
  }

  public ImportOperation fail(List<String> uploaded) {
    requireUploading();
    return new ImportOperation(
        operationId,
        digest,
        ImportState.FAILED,
        mergeUploaded(uploaded),
        List.of(),
        warnings,
        createdAt);
  }

  public ImportOperation complete(List<String> uploaded, List<ImportedDocument> documents) {
    requireUploading();
    return new ImportOperation(
        operationId,
        digest,
        ImportState.COMPLETED,
        mergeUploaded(uploaded),
        documents,
        warnings,
        createdAt);
  }

  private void requireUploading() {
    if (state != ImportState.UPLOADING) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private List<String> mergeUploaded(List<String> uploaded) {
    // 进度、失败或完成快照只能追加确认资源，较短的调用方快照不能抹掉孤儿线索。
    LinkedHashSet<String> confirmed = new LinkedHashSet<>(uploadedAssetIds);
    confirmed.addAll(uploaded);
    return List.copyOf(confirmed);
  }

  /**
   * @param id    新页面UUID
   * @param path  源文件路径
   * @param title 已确认页面标题
   */
  public record ImportedDocument(String id, String path, String title) {}
}
