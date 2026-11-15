package com.donts.backend.knowledge.api.edit;

import java.util.List;
import lombok.Builder;

/**
 * 无写入的候选摘要；有界变化范围不是完整diff。
 *
 * @param documentId        归属文档
 * @param baseRevision      预览基准修订
 * @param operationId       重试操作标识
 * @param digest            请求和候选的一致性摘要，不是授权或审批凭据
 * @param resultHash        候选标题与正文摘要
 * @param title             候选归一化标题
 * @param changedBlockIds   最多200个变化身份，包含删除的块
 * @param changedBlockCount 全部变化身份数
 * @param truncated         身份集合是否截断
 * @param warnings          Markdown转换损失告警
 */
@Builder(toBuilder = true)
public record ContentEditPreview(
    String documentId,
    long baseRevision,
    String operationId,
    String digest,
    String resultHash,
    String title,
    List<String> changedBlockIds,
    int changedBlockCount,
    boolean truncated,
    List<MarkdownWarning> warnings) {}
