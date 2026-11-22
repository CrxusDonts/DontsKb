package com.donts.backend.agent.application.skill.port;

import com.donts.backend.asset.api.AssetApi;
import java.time.Duration;
import java.util.Optional;

/** Agent Skill 压缩包（bundle.zip）在私有对象存储中的持久化端口。 */
public interface SkillBundleStore {
  /** 上传确定性打包后的技能 ZIP 归档并返回持久化引用与摘要。 */
  StoredBundle upload(String ownerId, byte[] zipBytes);

  /** 按可信归属、资产 ID 与预期 SHA-256 读取技能 ZIP 归档。 */
  byte[] read(String ownerId, String assetId, String expectedSha256);

  /** 为沙箱直接拉取签发短时只读预签名地址；对象存储预签名不可用时返回空。 */
  Optional<AssetApi.PresignedDownload> presignRead(
      String ownerId, String assetId, Duration validity);

  /** 尽最大努力补偿清理已不再被任何技能引用的私有 bundle 资产。 */
  void discardUnreferenced(String ownerId, String assetId);

  /**
   * 已持久化技能压缩包的不可变资产引用与完整性摘要。
   *
   * @param assetId 私有资产 ID
   * @param sha256 ZIP 字节的小写十六进制 SHA-256 摘要
   * @param size ZIP 字节大小
   */
  record StoredBundle(String assetId, String sha256, int size) {}
}
