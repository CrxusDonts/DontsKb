package com.donts.backend.blog.interfaces.http.share.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/** 轮换单篇文章分享令牌的 HTTP 请求体。 */
@Getter
@Setter
public class RotateDocumentShareRequest {
  /** 乐观锁期望修订号（必填非 null）。 */
  @JsonSetter(nulls = Nulls.FAIL)
  private Long baseRevision;
}
