package com.donts.backend.application.asset;

import com.donts.backend.asset.api.AssetReferenceChecker;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 跨模块附件引用检查实现，防止在无外键数据库上误删仍被引用的私有附件。 */
@Component
@RequiredArgsConstructor
public class CrossModuleAssetReferenceChecker implements AssetReferenceChecker {
  /** 跨业务模块附件引用查询 Mapper。 */
  private final CrossModuleAssetReferenceMapper mapper;

  @Override
  public boolean isReferenced(String ownerId, String assetId) {
    return mapper.isReferenced(ownerId, assetId);
  }
}
