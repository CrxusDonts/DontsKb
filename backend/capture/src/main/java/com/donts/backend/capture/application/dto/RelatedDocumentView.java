package com.donts.backend.capture.application.dto;

/**
 * 确定性检索命中的可能相关知识页面建议。
 *
 * @param documentId 目标活动页面标识
 * @param title      页面当前标题
 * @param matchedBy  命中来源：tag、title 或 body
 * @param reason     面向用户的简短中文命中说明
 */
public record RelatedDocumentView(
    String documentId, String title, String matchedBy, String reason) {}
