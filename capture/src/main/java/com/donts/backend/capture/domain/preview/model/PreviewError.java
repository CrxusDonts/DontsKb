package com.donts.backend.capture.domain.preview.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 网页预览的有限失败原因，持久化和HTTP只输出稳定编码。
 */
@Getter
@RequiredArgsConstructor
public enum PreviewError {
  /**
   * 目标地址不符合公共网络访问策略。
   */
  BLOCKED_TARGET("blocked_target", "目标地址不允许访问"),
  /**
   * 网络不可用、超时或任务取消。
   */
  NETWORK_ERROR("network_error", "网络请求失败"),
  /**
   * 响应或正文超过允许预算。
   */
  TOO_LARGE("too_large", "网页内容过大"),
  /**
   * 页面结构不能安全解析。
   */
  PARSE_ERROR("parse_error", "网页解析失败"),
  /**
   * 跳转次数超过固定上限。
   */
  TOO_MANY_REDIRECTS("too_many_redirects", "网页跳转过多"),
  /**
   * 目标返回客户端错误或非成功状态。
   */
  HTTP_4XX("http_4xx", "网页请求被拒绝"),
  /**
   * 目标服务返回服务器错误。
   */
  HTTP_5XX("http_5xx", "目标服务异常"),
  /**
   * 响应并非允许的HTML内容。
   */
  NON_HTML("non_html", "目标不是HTML网页");

  /**
   * 对外及存储使用的稳定失败编码。
   */
  private final String code;

  /**
   * 失败原因的中文含义。
   */
  private final String desc;
}
