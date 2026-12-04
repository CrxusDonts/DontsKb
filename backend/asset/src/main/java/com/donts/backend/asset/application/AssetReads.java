package com.donts.backend.asset.application;

import com.donts.backend.asset.api.AssetApi.PresignedDownload;
import com.donts.backend.asset.domain.model.Asset;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;

/**
 * 私有与临时附件下载共享的长度/摘要校验及短时预签名构造协作者。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class AssetReads {
  /**
   * 核对已读取字节的长度与 SHA-256 摘要是否与登记元数据严格一致。
   *
   * @param asset 附件元数据
   * @param bytes 从对象存储读取的原始字节
   * @return 校验通过的原始字节
   */
  static byte[] verifyBytes(Asset asset, byte[] bytes) {
    if (bytes == null
        || bytes.length != asset.size()
        || !Asset.sha256(bytes).equals(asset.sha256())) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    return bytes;
  }

  /**
   * 在预签名存储可用时签发短时只读能力地址，否则返回空。
   *
   * @param asset 已校验归属与状态的附件元数据
   * @param presignedReads 可选预签名读取存储提供者
   * @param clock 可信服务端时钟
   * @param validity 已校验的短时有效窗口
   * @return 可用时返回 {@link PresignedDownload}，未配置预签名存储时返回空
   */
  static Optional<PresignedDownload> presign(
      Asset asset,
      ObjectProvider<PresignedReadStorage> presignedReads,
      Clock clock,
      Duration validity) {
    PresignedReadStorage signer = presignedReads.getIfAvailable();
    if (signer == null) {
      return Optional.empty();
    }
    Instant expiresAt = clock.instant().plus(validity);
    URI url = signer.presignGet(asset.objectKey(), validity);
    return Optional.of(new PresignedDownload(url, asset.size(), asset.sha256(), expiresAt));
  }
}
