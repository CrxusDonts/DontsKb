package com.donts.backend.capture.interfaces.http.dto;

import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import java.util.List;
import lombok.Getter;
import lombok.Setter;

/**
 * 创建收集卡片的 HTTP 请求体；任何已知字段显式传入 null 均按严格协议拒绝。
 */
@Getter
@Setter
public class CreateCaptureRequest {
  /**
   * 客户端幂等操作 UUID。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String clientOperationId;

  /**
   * 原始材料正文文本（存在 URL 或附件时可省略）。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String rawText;

  /**
   * 网页来源 URL（纯链接正文中亦可省略并由服务端自动识别）。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String sourceUrl;

  /**
   * 可选用户自定义标题。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String title;

  /**
   * 创建时同步附带的首条轻追记正文。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private String entry;

  /**
   * 初始用户标签列表。
   */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<String> tags;

  /**
   * 初始关联私有附件 UUID 列表。
   */
  @JsonSetter(nulls = Nulls.FAIL, contentNulls = Nulls.FAIL)
  private List<String> assetIds;

  /**
   * 浏览器扩展直传的网页正文快照草稿。
   */
  @JsonSetter(nulls = Nulls.FAIL)
  private ClientSnapshotRequest clientSnapshot;
}
