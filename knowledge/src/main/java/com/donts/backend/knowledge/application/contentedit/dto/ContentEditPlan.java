package com.donts.backend.knowledge.application.contentedit.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * 在一个文档修订上顺序执行的编辑计划。
 * @param operationId 客户端UUID，同一计划重试保持不变
 * @param baseRevision 读取时的正修订
 * @param title 可选新标题，null保留当前标题
 * @param operations 最多100项语义操作，仅改标题时可为空
 */
public record ContentEditPlan(
    String operationId,
    @JsonProperty(value = "baseRevision", required = true) long baseRevision,
    String title,
    List<ContentEditOperation> operations) {}
