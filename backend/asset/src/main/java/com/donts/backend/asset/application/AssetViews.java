package com.donts.backend.asset.application;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.domain.model.Asset;

/** 上传、读取和临时附件对外提供同一份不可变元数据。 */
public final class AssetViews {
  private AssetViews() {}

  public static AssetView from(Asset asset) {
    return AssetView.builder()
        .id(asset.id())
        .fileName(asset.fileName())
        .contentType(asset.contentType())
        .size(asset.size())
        .sha256(asset.sha256())
        .createdAt(asset.createdAt())
        .build();
  }
}
