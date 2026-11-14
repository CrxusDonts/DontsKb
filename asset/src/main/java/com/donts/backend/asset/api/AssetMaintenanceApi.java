package com.donts.backend.asset.api;

import com.donts.backend.asset.api.placement.TaskFilePlacement;
import java.util.Optional;

/** 临时对象维护边界；不接受普通附件或已发布作品。 */
public interface AssetMaintenanceApi {
  void expireDue();

  Optional<TemporaryAssetView> recoverTemporary(String owner, String operationId);

  TemporaryAssetView putTemporary(
      String owner,
      String operationId,
      TaskFilePlacement placement,
      String fileName,
      String mediaType,
      byte[] bytes);

  AssetApi.AssetDownload readTemporary(String owner, String temporaryId);

  void expireTemporary(String owner, String operationId, String temporaryId);
}
