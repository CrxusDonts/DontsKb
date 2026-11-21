package com.donts.backend.capture.domain.model;

/**
 * 收集卡片关联的附件引用及其真实图片尺寸。
 *
 * @param assetId  私有附件标识
 * @param position 在卡片中的从 0 开始的排列位置
 * @param width    图片像素宽度，非图片或无法解码时为 null
 * @param height   图片像素高度，非图片或无法解码时为 null
 */
public record CaptureAsset(String assetId, int position, Integer width, Integer height) {}
