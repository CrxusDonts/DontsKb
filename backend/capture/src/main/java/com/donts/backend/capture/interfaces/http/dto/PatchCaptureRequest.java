package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/**
 * 收集卡片即改即存的局部更新请求体。
 */
@Getter
@Setter
public class PatchCaptureRequest {
  /**
   * 设置新的用户标题。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String title;

  /**
   * 显式清空用户标题（不可与非空 title 同时传入）。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean clearTitle;

  /**
   * 切换置顶状态。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean pinned;

  /**
   * 切换归档状态。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private Boolean archived;

  /**
   * 可选乐观并发基准修订；省略时按服务端原子局部更新。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private Long baseRevision;
}
