package com.donts.backend.agent.application.content.artifact.dto;

/** 真实PNG私有资产元数据。
 * @param name 全部页面名称
 * @param assetId 私有PNG身份
 * @param width 实际像素宽
 * @param height 实际像素高
 */
public record ArtifactPage(String name, String assetId, int width, int height) {}
