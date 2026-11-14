package com.donts.backend.asset.api;

import com.donts.backend.asset.api.placement.AssetPlacement;

/**
 * 服务端业务材料的幂等不可变上传；operationId来自持久业务操作，不能改用新键核实未知结果。
 */
public interface AssetUploadApi {
  AssetApi.AssetView uploadOnce(
      String ownerId, String operationId, String fileName, String mediaType, byte[] bytes);

  /** 只接受长期输入或作品位置；临时对象有独立维护边界。 */
  default AssetApi.AssetView uploadOnce(
      String ownerId,
      String operationId,
      AssetPlacement placement,
      String fileName,
      String mediaType,
      byte[] bytes) {
    throw new UnsupportedOperationException("Managed placements unavailable");
  }
}
