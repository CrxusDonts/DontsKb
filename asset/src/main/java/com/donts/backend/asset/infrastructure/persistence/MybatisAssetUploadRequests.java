package com.donts.backend.asset.infrastructure.persistence;

import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.repository.AssetUploadRequests;
import com.donts.backend.common.json.JsonUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisAssetUploadRequests implements AssetUploadRequests {
  private final AssetUploadMapper mapper;

  @Override
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public Asset reserve(String owner, String operation, Asset candidate) {
    String candidateJson = JsonUtils.toJson(candidate);
    mapper.reserve(owner, operation, candidate.id(), candidateJson);
    String persistedJson = mapper.find(owner, operation);
    return JsonUtils.fromJson(persistedJson, Asset.class);
  }
}
