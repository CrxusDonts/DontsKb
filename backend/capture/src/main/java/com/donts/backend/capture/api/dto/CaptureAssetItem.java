package com.donts.backend.capture.api.dto;

/**
 * 收集卡片关联的附件公开视图。
 *
 * @param assetId  私有附件标识
 * @param position 从 0 开始的排列位置
 * @param width    图片像素宽度，非图片或未解码时为 null
 * @param height   图片像素高度，非图片或未解码时为 null
 */
public record CaptureAssetItem(String assetId, int position, Integer width, Integer height) {}
