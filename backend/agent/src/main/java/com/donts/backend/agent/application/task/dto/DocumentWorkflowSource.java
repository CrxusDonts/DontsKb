package com.donts.backend.agent.application.task.dto;

/**
 * 受理时冻结的选定材料元数据。正文保存在任务材料内。
 *
 * @param target 已检验的目标
 * @param digest 规范化提交摘要
 * @param sourceKind 原卡片种类或图形格式
 * @param sourceUrl 卡片来源 URL
 * @param sourceMode 取材方式
 */
public record DocumentWorkflowSource(
    DocumentWorkflowView target,
    String digest,
    String sourceKind,
    String sourceUrl,
    String sourceMode) {}
