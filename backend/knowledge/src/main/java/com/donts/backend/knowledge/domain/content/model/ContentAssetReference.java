package com.donts.backend.knowledge.domain.content.model;

/**
 * 正文中的去重私有资源引用，不携带存储地址或鉴权凭据。
 *
 * @param assetId 资源UUID标识，按正文首次出现的顺序返回
 * @param image   同一资源只要有一次assetImage用途即为true
 */
public record ContentAssetReference(String assetId, boolean image) {}
