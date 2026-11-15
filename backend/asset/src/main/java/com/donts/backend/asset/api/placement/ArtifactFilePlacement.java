package com.donts.backend.asset.api.placement;

/**
 * 不可变作品版本目录。
 * @param artifactId 作品
 * @param version 正整数版本
 * @param area 文件角色
 * @param relativePath 规范化相对路径
 */
public record ArtifactFilePlacement(
    String artifactId, int version, ArtifactFileArea area, String relativePath)
    implements AssetPlacement {
  public ArtifactFilePlacement {
    artifactId = PlacementPaths.id(artifactId);
    if (version < 1 || area == null) {
      throw new IllegalArgumentException("Invalid artifact version or area");
    }
    relativePath = PlacementPaths.path(relativePath);
  }
}
