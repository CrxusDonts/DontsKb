package com.donts.backend.agent.application.content.artifact.dto;

import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * HTML 作品静态检查产生的告警编码。
 */
@Getter
@RequiredArgsConstructor
public enum HtmlWarningCode {
  /**
   * 仅检查HTML结构与声明，未在服务端执行脚本或验证运行效果。
   */
  HTML_STRUCTURE_ONLY("HTML_STRUCTURE_ONLY", "仅核实源码结构与声明，服务端未执行作品脚本或验证运行效果。"),

  /**
   * 作品声明禁用外部资源，隔离预览将阻断外部网络请求。
   */
  HTML_EXTERNAL_RESOURCES_BLOCKED("HTML_EXTERNAL_RESOURCES_BLOCKED", "该作品声明禁用外部资源，隔离预览会阻止网络依赖。"),

  /**
   * 作品显式允许经客户端隔离规则检查的外部资源，批准前需人工核对。
   */
  HTML_EXTERNAL_RESOURCES_DECLARED(
      "HTML_EXTERNAL_RESOURCES_DECLARED", "作品显式允许经客户端隔离规则检查的外部资源，批准前需核对该声明。");

  /**
   * 稳定告警协议编码。
   */
  private final String code;

  /**
   * 中文告警说明。
   */
  private final String desc;

  /**
   * 构造面向公开契约的结构化告警对象。
   *
   * @return 标准化告警条目
   */
  public MarkdownWarning toWarning() {
    return new MarkdownWarning(code, desc);
  }
}
