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

  /** 仅对已拥有且未过期临时对象读取有界范围；调用者负责分块完整性验证。 */
  byte[] readTemporaryRange(String owner, String temporaryId, long offset, int length);

  void expireTemporary(String owner, String operationId, String temporaryId);
}
