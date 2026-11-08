package com.donts.backend.knowledge.domain.content.editor.model;

/**
 * 每次块引用的资源用途和声明元数据；相同资源可在不同块承担不同用途。
 *
 * @param assetId  私有资源标识
 * @param blockId  来源块身份
 * @param usage    资源用途
 * @param filename 图片、文件和 HTML 声明的文件名；图表无此声明
 * @param mimeType 声明媒体类型；图表用途由应用规则决定
 * @param size     声明字节数；图表无此声明
 */
public record EditorAssetReference(
    String assetId,
    String blockId,
    EditorAssetUsage usage,
    String filename,
    String mimeType,
    Long size) {}
