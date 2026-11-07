package com.donts.backend.asset.domain.repository;

import com.donts.backend.asset.domain.model.Asset;

public interface AssetUploadRequests {
  Asset reserve(String owner, String operationId, Asset candidate);
}
