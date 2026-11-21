package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import lombok.Getter;
import lombok.Setter;

/**
 * 浏览器扩展创建卡片时直传的网页正文与元信息快照请求体。
 */
@Getter
@Setter
public class ClientSnapshotRequest {
  /**
   * 网页提取标题。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String title;

  /**
   * 网页提取摘要描述。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String description;

  /**
   * 站点名称。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String siteName;

  /**
   * 文章作者名称。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String author;

  /**
   * 封面图公开网址（仅传递地址，由后端校验下载并落盘私有存储）。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String coverImageUrl;

  /**
   * 扩展端提取的网页主文 Markdown 正文。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String readableMarkdown;
}
