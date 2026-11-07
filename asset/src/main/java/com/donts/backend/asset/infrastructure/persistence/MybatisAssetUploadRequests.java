package com.donts.backend.asset.infrastructure.persistence;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.common.json.JsonUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;

@Repository
@RequiredArgsConstructor
public class MybatisAssetUploadRequests implements AssetUploadRequests {
  private final AssetUploadMapper mapper;

  @Override
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public Asset reserve(String owner, String operation, Asset candidate) {
    mapper.reserve(owner, operation, candidate.id(), JsonUtils.toJson(candidate));
    return JsonUtils.fromJson(mapper.find(owner, operation), Asset.class);
  }
}
