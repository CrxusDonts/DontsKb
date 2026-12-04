package com.donts.backend.agent.application.content.dto;

/** 继续运行时可直接用于检查或审批的已有候选，尚无正式保存回执。
 * @param documentId 目标文档
 * @param baseRevision 候选基准修订
 * @param candidateRef 模型可复用的候选版本引用
 * @param status 就绪或待修正
 * @param label 分段名称
 */
public record ReviewableEdit(
    String documentId, long baseRevision, String candidateRef, String status, String label) {}
