package com.donts.backend.asset.api;

import com.donts.backend.asset.api.placement.TaskFilePlacement;
import java.time.Duration;
import java.util.Collection;
import java.util.Optional;
import java.util.Set;

/** 临时对象维护边界；不接受普通附件或已发布作品。 */
public interface AssetMaintenanceApi {
  void expireDue();

  /**
   * 按归属者与未过期 {@code stored} 状态批量筛选仍然有效的临时对象标识。
   *
   * @param owner 可信服务端归属账号标识
   * @param temporaryIds 待筛选的临时对象标识集合
   * @return 仍归属该账号、处于 {@code stored} 状态且未过期的临时对象标识集合
   */
  Set<String> filterStoredTemporaryIds(String owner, Collection<String> temporaryIds);

  Optional<TemporaryAssetView> recoverTemporary(String owner, String operationId);

  TemporaryAssetView putTemporary(
      String owner,
      String operationId,
      TaskFilePlacement placement,
      String fileName,
      String mediaType,
      byte[] bytes);

  AssetApi.AssetDownload readTemporary(String owner, String temporaryId);

  /**
   * 仅限内部受控调用：在校验归属与未过期状态后为临时对象签发短时只读预签名地址，预签名存储不可用时返回空。
   *
   * @param ownerId 可信服务端归属账号标识
   * @param temporaryId 临时对象标识
   * @param validity 短时签名有效时长，允许范围 1..120 秒
   * @return 含短时只读签名地址与完整性摘要的结果；预签名存储不可用时为空
   */
  default Optional<AssetApi.PresignedDownload> presignTemporaryRead(
      String ownerId, String temporaryId, Duration validity) {
    return Optional.empty();
  }

  /** 仅对已拥有且未过期临时对象读取有界范围；调用者负责分块完整性验证。 */
  byte[] readTemporaryRange(String owner, String temporaryId, long offset, int length);

  void expireTemporary(String owner, String operationId, String temporaryId);
}
