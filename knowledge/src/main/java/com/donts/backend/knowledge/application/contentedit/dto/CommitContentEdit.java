package com.donts.backend.knowledge.application.contentedit.dto;

/**
 * 提交与已检查候选一致的计划。
 * @param plan 原编辑计划
 * @param digest preview返回的一致性摘要
 */
public record CommitContentEdit(ContentEditPlan plan, String digest) {}
