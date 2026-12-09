package com.donts.backend.asset.domain.repository;

import com.donts.backend.asset.api.placement.AssetPlacement;
import com.donts.backend.asset.domain.model.Asset;
import java.util.List;
import java.util.Optional;

public interface AssetRepository {
  void insert(Asset asset);

  /** 真实适配必须在短事务中同时发布位置元数据。 */
  default void insertPlaced(Asset asset, AssetPlacement placement) {
    insert(asset);
  }

  Optional<Asset> findOwned(String ownerId, String assetId);

  /** 在读写事务写入附件引用前按可信归属读取并持 {@code FOR KEY SHARE} 行锁，防止与并发删除交错。 */
  default Optional<Asset> findOwnedForKeyShare(String ownerId, String assetId) {
    return findOwned(ownerId, assetId);
  }

  List<Asset> listOwned(String ownerId, List<String> assetIds);

  /** 在读写事务批量写入附件引用前按稳定主键顺序持 {@code FOR KEY SHARE} 行锁，防止与并发删除交错。 */
  default List<Asset> listOwnedForKeyShare(String ownerId, List<String> assetIds) {
    return listOwned(ownerId, assetIds);
  }

  /**
   * 仅当归属附件未绑定任何放置位置或业务外键时删除元数据，成功返回 true。
   */
  default boolean deleteOwnedIfUnreferenced(String ownerId, String assetId) {
    return false;
  }
}
