package com.donts.backend.asset.infrastructure.persistence.directupload;

import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DirectUploadRow {
  /**
   * 可信账号标识，所有业务读取都必须限定归属。
   */
  private String ownerId;

  /**
   * 本人请求的幂等操作标识。
   */
  private String operationId;

  /**
   * 会话及附件共用的稳定随机标识。
   */
  private String assetId;

  /**
   * 首次校验通过的不可变附件元数据 JSON，不包含签名能力。
   */
  private String prepared;

  /**
   * pending、completed 或 deleting 状态编码。
   */
  private String status;

  /**
   * 最初固定的上传失效时刻，重签不延长。
   */
  private Instant expiresAt;

  /**
   * 清理认领时刻，删除失败后允许在六十秒租约失效后重试。
   */
  private Instant claimedAt;
}
