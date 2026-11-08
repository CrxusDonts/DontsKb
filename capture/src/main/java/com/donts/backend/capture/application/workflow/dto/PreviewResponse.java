package com.donts.backend.capture.application.workflow.dto;

import com.donts.backend.capture.domain.workflow.model.CaptureSelection;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 服务器冻结的真实原生正文预览，不创建正式页面或修改材料。
 *
 * @param id                 预览与确认共用的客户端操作号
 * @param mode               create 或 append
 * @param title              实际写入标题，追加时保留目标原标题
 * @param parentId           新建父页面，其他情况为 null
 * @param position           新建零基位置，null 表示末尾或追加模式
 * @param targetDocumentId   追加目标，新建为 null
 * @param targetBaseRevision 追加目标修订，新建为 null
 * @param items              已冻结的材料标识与修订
 * @param content            已完整校验的知识原生正文，追加时包含原正文
 * @param digest             冻结载荷的 SHA-256
 * @param expiresAt          未确认预览的过期时刻，创建后三十分钟
 */
@Builder
public record PreviewResponse(
    String id,
    String mode,
    String title,
    @JsonInclude(JsonInclude.Include.ALWAYS) String parentId,
    @JsonInclude(JsonInclude.Include.ALWAYS) Integer position,
    @JsonInclude(JsonInclude.Include.ALWAYS) String targetDocumentId,
    @JsonInclude(JsonInclude.Include.ALWAYS) Long targetBaseRevision,
    List<CaptureSelection> items,
    DocumentContent content,
    String digest,
    Instant expiresAt) {
  public PreviewResponse {
    items = List.copyOf(items);
  }
}
