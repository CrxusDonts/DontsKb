package com.donts.backend.blog.interfaces.http.share.dto;

import com.donts.backend.blog.application.share.dto.ShareExpirationPolicy;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/** 创建或更新单篇文章私密链接分享的 HTTP 请求体。 */
@Getter
@Setter
public class UpsertDocumentShareRequest {
  /** 是否开启对外只读链接访问（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean enabled;

  /** 可选有效期策略：keep / never / until；显式 null 拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private ShareExpirationPolicy expirationPolicy;

  /** 当 expirationPolicy=until 时的未来过期时刻（UTC ISO-8601）；显式 null 拒绝。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Instant expiresAt;

  /** 更新已有分享时的乐观锁期望修订号（首次创建可省略或传 0，显式 null 拒绝）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Long baseRevision;
}
