package com.donts.backend.asset.domain.repository;

import com.donts.backend.asset.domain.model.Asset;
import java.util.List;
import java.util.Optional;

public interface AssetRepository {
  void insert(Asset asset);

  Optional<Asset> findOwned(String ownerId, String assetId);

  List<Asset> listOwned(String ownerId, List<String> assetIds);
}
