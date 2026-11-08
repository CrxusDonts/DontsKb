package com.donts.backend.asset.api;

/**
 * 服务端业务材料的幂等不可变上传；operationId来自持久业务操作，不能改用新键核实未知结果。
 */
public interface AssetUploadApi {
  AssetApi.AssetView uploadOnce(
      String ownerId, String operationId, String fileName, String mediaType, byte[] bytes);
}
