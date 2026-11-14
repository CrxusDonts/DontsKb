package com.donts.backend.agent.application.content.artifact.dto;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 作品准备、渲染与引用校验阶段的结构化诊断编码。
 */
@Getter
@RequiredArgsConstructor
public enum ArtifactIssueCode {
  /**
   * 源码编码或NUL字符校验失败。
   */
  SOURCE_ENCODING_INVALID("SOURCE_ENCODING_INVALID", "源码必须是非空无NUL的完整UTF-8文本", false),

  /**
   * 源码体积或长度超出当前作品预算。
   */
  SOURCE_BUDGET_EXCEEDED("SOURCE_BUDGET_EXCEEDED", "源码超出当前作品预算", false),

  /**
   * HTML作品缺少显式完整html/body结构。
   */
  HTML_DOCUMENT_REQUIRED("HTML_DOCUMENT_REQUIRED", "必须提供完整的html/body文档源码", false),

  /**
   * 图源禁止声明DTD或XML实体。
   */
  DIAGRAM_DTD_FORBIDDEN("DIAGRAM_DTD_FORBIDDEN", "图源不能声明DTD或实体", false),

  /**
   * XML解析或序列化失败。
   */
  DIAGRAM_XML_INVALID("DIAGRAM_XML_INVALID", "XML语法或序列化无效", false),

  /**
   * 图源包含不支持的XML元素或结构层次异常。
   */
  DIAGRAM_XML_ELEMENT_INVALID("DIAGRAM_XML_ELEMENT_INVALID", "图源XML元素或结构无效", false),

  /**
   * 图源页面或cell身份为空、超长或重复。
   */
  DIAGRAM_ID_INVALID("DIAGRAM_ID_INVALID", "页面或cell身份无效", false),

  /**
   * 图源页数为0或超过上限。
   */
  DIAGRAM_PAGE_LIMIT("DIAGRAM_PAGE_LIMIT", "图源页数不符合限制", false),

  /**
   * 压缩图源解压后超过体积上限。
   */
  DIAGRAM_DECOMPRESSION_LIMIT("DIAGRAM_DECOMPRESSION_LIMIT", "压缩图源解压后超过体积限制", false),

  /**
   * 压缩图源不是有效的Base64/DEFLATE/UTF-8数据。
   */
  DIAGRAM_COMPRESSED_INVALID("DIAGRAM_COMPRESSED_INVALID", "压缩图源解码失败", false),

  /**
   * 图源累计cell数量超出上限。
   */
  DIAGRAM_CELL_LIMIT("DIAGRAM_CELL_LIMIT", "图源cell数量超过上限", false),

  /**
   * 图源没有任何可见节点或连线。
   */
  DIAGRAM_EMPTY("DIAGRAM_EMPTY", "图源没有可见节点或连线", false),

  /**
   * 图源cell父子或源目引用无效或成环。
   */
  DIAGRAM_REFERENCE_INVALID("DIAGRAM_REFERENCE_INVALID", "图源cell引用关系无效", false),

  /**
   * 图源坐标或尺寸不是有界有限数值。
   */
  DIAGRAM_GEOMETRY_INVALID("DIAGRAM_GEOMETRY_INVALID", "图源几何坐标或尺寸无效", false),

  /**
   * 图源包含禁止的外部资源、脚本或协议。
   */
  DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN(
      "DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN", "图源包含禁止的外部资源或脚本属性", false),

  /**
   * 离线渲染环境不支持MathJax数学公式。
   */
  DIAGRAM_MATH_UNAVAILABLE("DIAGRAM_MATH_UNAVAILABLE", "当前离线渲染包不支持MathJax公式", false),

  /**
   * Mermaid语法解析失败。
   */
  MERMAID_PARSE_FAILED("MERMAID_PARSE_FAILED", "Mermaid语法解析失败", false),

  /**
   * 固定渲染器拒绝或无法核实渲染输出。
   */
  RENDER_CONTENT_FAILED("RENDER_CONTENT_FAILED", "渲染输入或输出校验失败", false),

  /**
   * 作品实际存储字节超过保留预算。
   */
  ARTIFACT_BUDGET_EXHAUSTED("ARTIFACT_BUDGET_EXHAUSTED", "作品实际字节超出预算", false),

  /**
   * 私有资产上传结果尚未核实。
   */
  UPLOAD_RESULT_UNVERIFIED("UPLOAD_RESULT_UNVERIFIED", "作品上传结果尚未核实", false),

  /**
   * 引用了非法或非当前目标READY状态的作品。
   */
  ARTIFACT_REFERENCE_INVALID("ARTIFACT_REFERENCE_INVALID", "作品引用无效或覆盖了受保护属性", false),

  /**
   * 远端渲染环境未就绪或执行异常。
   */
  RENDERER_UNAVAILABLE("RENDERER_UNAVAILABLE", "远端渲染环境不可用", true),

  /**
   * 远端渲染执行超时。
   */
  RENDER_TIMEOUT("RENDER_TIMEOUT", "远端渲染执行超时", true),

  /**
   * 远端渲染实例释放尚未确认。
   */
  RENDER_CLEANUP_PENDING("RENDER_CLEANUP_PENDING", "远端渲染实例释放尚未确认", true),

  /**
   * 远端渲染并发槽位已满。
   */
  TEMPORARY_BUSY("TEMPORARY_BUSY", "远端渲染服务暂时繁忙", true),

  /**
   * 私有资产上传等依赖服务不可用。
   */
  DEPENDENCY_UNAVAILABLE("DEPENDENCY_UNAVAILABLE", "作品所需的依赖服务不可用", true);

  /**
   * 稳定诊断协议编码。
   */
  private final String code;

  /**
   * 诊断编码的中文说明。
   */
  private final String desc;

  /**
   * 是否属于外部或执行环境问题，决定是否转入UNAVAILABLE而不消费内容修复预算。
   */
  private final boolean environment;

  /**
   * 按诊断编码查找枚举项。
   *
   * @param code 诊断编码
   * @return 匹配的作品诊断编码
   */
  public static Optional<ArtifactIssueCode> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (ArtifactIssueCode item : values()) {
      if (item.code.equals(code)) {
        return Optional.of(item);
      }
    }
    return Optional.empty();
  }
}
