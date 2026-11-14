package com.donts.backend.agent.application.content.artifact.dto;

/**
 * 私有 PNG 附件的元数据。
 *
 * @param name    页面名称
 * @param assetId 私有 PNG 附件标识
 * @param width   宽度，单位像素
 * @param height  高度，单位像素
 */
public record ArtifactPage(String name, String assetId, int width, int height) {}
