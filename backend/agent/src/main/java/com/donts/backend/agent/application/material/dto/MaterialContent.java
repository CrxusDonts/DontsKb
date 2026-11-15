package com.donts.backend.agent.application.material.dto;

/**
 * 冻结材料的内部存储表示。
 *
 * @param metadata 冻结材料的身份、来源与完整性元数据
 * @param body     内联冻结正文，已卸载为私有附件时为 null
 * @param assetId  卸载正文的私有附件标识，内联存储时为 null
 */
public record MaterialContent(MaterialView metadata, String body, String assetId) {}
