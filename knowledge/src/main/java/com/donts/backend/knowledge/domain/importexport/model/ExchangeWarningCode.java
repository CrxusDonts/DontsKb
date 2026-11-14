package com.donts.backend.knowledge.domain.importexport.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 知识空间导入导出规划产出的结构化告警编码。
 */
@Getter
@RequiredArgsConstructor
public enum ExchangeWarningCode {
  /**
   * Markdown 页内块定位不作为原生块地址保留。
   */
  FRAGMENT_NOT_PRESERVED("fragment_not_preserved", "Markdown页内块定位不作为原生块地址保留"),

  /**
   * 内部链接目标不在导出选择中，未自动扩大导出范围。
   */
  UNSELECTED_DOCUMENT_LINK("unselected_document_link", "内部链接目标不在导出选择中，未自动扩大导出范围"),

  /**
   * 未包含在归档中的内部页面链接已保留显示文字。
   */
  UNSELECTED_LINK_AS_TEXT("unselected_link_as_text", "未包含在归档中的内部页面链接已保留显示文字"),

  /**
   * HTML 原始文件已保留，外部资源默认关闭且预览不执行源码。
   */
  HTML_EXTERNAL_RESOURCES_DISABLED(
      "html_external_resources_disabled", "HTML原始文件已保留，外部资源默认关闭且预览不执行源码"),

  /**
   * 未被正文引用的文件不会上传。
   */
  UNUSED_ASSET("unused_asset", "未被正文引用的文件不会上传"),

  /**
   * 已忽略系统辅助文件。
   */
  SYSTEM_FILE_SKIPPED("system_file_skipped", "已忽略系统辅助文件");

  /**
   * 稳定导入导出告警编码。
   */
  private final String code;

  /**
   * 中文告警说明。
   */
  private final String desc;

  /**
   * 构造归属指定文件路径的 {@link ImportPlan.Warning}。
   *
   * @param path 归档内相对路径
   * @return 导入导出规划告警
   */
  public ImportPlan.Warning at(String path) {
    return new ImportPlan.Warning(path, code, desc);
  }
}
