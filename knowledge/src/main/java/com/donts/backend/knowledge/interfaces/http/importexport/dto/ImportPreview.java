package com.donts.backend.knowledge.interfaces.http.importexport.dto;

import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import java.util.List;

/**
 * @param digest     原始上传摘要，确认需回传
 * @param documents  可检查完整正文与层级/标签，尚未创建页面
 * @param assetCount 实际引用且确认时才上传的资源数
 * @param warnings   固定转换告警
 */
public record ImportPreview(
    String digest,
    List<ImportPlan.PlannedDocument> documents,
    int assetCount,
    List<ImportPlan.Warning> warnings) {}
