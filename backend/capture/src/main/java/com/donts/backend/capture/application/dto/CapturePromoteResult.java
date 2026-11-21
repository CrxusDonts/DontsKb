package com.donts.backend.capture.application.dto;

/**
 * 一键将收集卡片沉淀为知识库正式页面的返回结果。
 *
 * @param documentId 新建知识库页面主键
 * @param title      新建页面标题
 */
public record CapturePromoteResult(String documentId, String title) {}
