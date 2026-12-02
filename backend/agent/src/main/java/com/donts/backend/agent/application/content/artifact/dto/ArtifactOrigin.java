package com.donts.backend.agent.application.content.artifact.dto;

/**
 * 冻结源码对应的正文块身份。准备作品时保留，用于拦截对原块的过时替换。
 *
 * @param documentId 来源文章
 * @param blockId 来源块
 * @param blockFingerprint 来源块的规范化摘要
 * @param externalResources 来源 HTML 块的外部资源状态
 */
public record ArtifactOrigin(
    String documentId, String blockId, String blockFingerprint, boolean externalResources) {}
