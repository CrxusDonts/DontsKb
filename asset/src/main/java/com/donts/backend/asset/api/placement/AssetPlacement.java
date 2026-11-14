package com.donts.backend.asset.api.placement;

/** 仅供可信业务调用的受控位置；公开HTTP不接受对象键。 */
public sealed interface AssetPlacement permits TaskFilePlacement, ArtifactFilePlacement {
  String relativePath();
}
