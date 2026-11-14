package com.donts.backend.knowledge.domain.content.editor.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 原生编辑器节点的明确类型；协议边界使用稳定 Tiptap 编码。
 */
@Getter
@RequiredArgsConstructor
public enum EditorNodeType {
  /**
   * 文档根节点。
   */
  DOC("doc", "文档根节点"),
  /**
   * 正文段落。
   */
  PARAGRAPH("paragraph", "正文段落"),
  /**
   * 分级标题。
   */
  HEADING("heading", "分级标题"),
  /**
   * 行内文字。
   */
  TEXT("text", "行内文字"),
  /**
   * 行内换行。
   */
  HARD_BREAK("hardBreak", "行内换行"),
  /**
   * 内部文档或块链接。
   */
  INTERNAL_LINK("internalLink", "内部文档或块链接"),
  /**
   * 引用块。
   */
  BLOCKQUOTE("blockquote", "引用块"),
  /**
   * 代码块。
   */
  CODE_BLOCK("codeBlock", "代码块"),
  /**
   * 分隔线。
   */
  HORIZONTAL_RULE("horizontalRule", "分隔线"),
  /**
   * 无序列表。
   */
  BULLET_LIST("bulletList", "无序列表"),
  /**
   * 有序列表。
   */
  ORDERED_LIST("orderedList", "有序列表"),
  /**
   * 任务列表。
   */
  TASK_LIST("taskList", "任务列表"),
  /**
   * 普通列表项。
   */
  LIST_ITEM("listItem", "普通列表项"),
  /**
   * 任务列表项。
   */
  TASK_ITEM("taskItem", "任务列表项"),
  /**
   * 提示块。
   */
  CALLOUT("callout", "提示块"),
  /**
   * 折叠块。
   */
  DETAILS("details", "折叠块"),
  /**
   * 折叠块摘要。
   */
  DETAILS_SUMMARY("detailsSummary", "折叠块摘要"),
  /**
   * 折叠块正文。
   */
  DETAILS_CONTENT("detailsContent", "折叠块正文"),
  /**
   * 分栏中的单列。
   */
  COLUMN("column", "分栏中的单列"),
  /**
   * 分栏容器。
   */
  COLUMNS("columns", "分栏容器"),
  /**
   * 表格单元格。
   */
  TABLE_CELL("tableCell", "表格单元格"),
  /**
   * 表格标题单元格。
   */
  TABLE_HEADER("tableHeader", "表格标题单元格"),
  /**
   * 表格行。
   */
  TABLE_ROW("tableRow", "表格行"),
  /**
   * 表格容器。
   */
  TABLE("table", "表格容器"),
  /**
   * 文件附件。
   */
  ATTACHMENT("attachment", "文件附件"),
  /**
   * 资源图片。
   */
  ASSET_IMAGE("assetImage", "资源图片"),
  /**
   * HTML作品。
   */
  HTML_EMBED("htmlEmbed", "HTML作品"),
  /**
   * 图表作品。
   */
  DIAGRAM("diagram", "图表作品");

  /**
   * 与原生 Tiptap JSON type 字段一致的稳定编码。
   */
  private final String code;

  /**
   * 节点类型的中文说明。
   */
  private final String desc;

  /**
   * 按精确节点编码查找类型，未知编码返回空。
   *
   * @param code 原生 Tiptap 节点编码
   * @return 匹配的节点类型
   */
  public static Optional<EditorNodeType> findByCode(String code) {
    for (EditorNodeType type : values()) {
      if (type.code.equals(code)) {
        return Optional.of(type);
      }
    }
    return Optional.empty();
  }

  /**
   * 解析协议中的精确节点编码，空值和未知编码均拒绝。
   *
   * @param code 原生 Tiptap 节点编码
   * @return 已声明的节点类型
   */
  public static EditorNodeType fromCode(String code) {
    return findByCode(code).orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }
}
