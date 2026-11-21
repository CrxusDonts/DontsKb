package com.donts.backend.capture.domain.snapshot.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 网页快照抓取或封面图下载的受控失败原因，持久化和 HTTP 只输出稳定编码。
 */
@Getter
@RequiredArgsConstructor
public enum SnapshotError {
  /**
   * 目标地址不符合公共网络访问策略。
   */
  BLOCKED_TARGET("blocked_target", "目标地址不允许访问", false),
  /**
   * 网络不可用、超时或任务取消。
   */
  NETWORK_ERROR("network_error", "网络请求失败", true),
  /**
   * 响应或正文超过允许预算。
   */
  TOO_LARGE("too_large", "网页内容过大", false),
  /**
   * 响应并非允许的 HTML 内容。
   */
  NON_HTML("non_html", "目标不是HTML网页", false),
  /**
   * 目标返回客户端错误或非成功状态。
   */
  HTTP_4XX("http_4xx", "网页请求被拒绝", false),
  /**
   * 目标服务返回服务器错误。
   */
  HTTP_5XX("http_5xx", "目标服务异常", true),
  /**
   * 页面结构不能安全解析。
   */
  PARSE_ERROR("parse_error", "网页解析失败", false),
  /**
   * 跳转次数超过固定上限。
   */
  TOO_MANY_REDIRECTS("too_many_redirects", "网页跳转过多", false),
  /**
   * 封面图片格式或内容校验失败。
   */
  INVALID_IMAGE("invalid_image", "图片格式不受支持", false);

  /**
   * 对外及存储使用的稳定失败编码。
   */
  private final String code;

  /**
   * 失败原因的中文含义。
   */
  private final String desc;

  /**
   * 是否允许后台指数退避重试。
   */
  private final boolean retryable;
}
