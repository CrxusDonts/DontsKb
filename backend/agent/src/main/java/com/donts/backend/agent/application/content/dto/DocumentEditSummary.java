package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.KnowledgeEditApi.PreparedEdit;
import com.donts.backend.knowledge.api.KnowledgeEditApi.ProposedDocument;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import java.util.List;
import java.util.Objects;
import lombok.Builder;
import org.apache.commons.lang3.StringUtils;

/**
 * 已保存版本的局部变化。同一位置的原生节点完全相等才计入未变区，包含标记、样式与块身份。
 * 中间区间可含未改动的块，文本仅供核对，不作为下一次写入的原生正文。
 *
 * @param title 保存后的标题
 * @param titleChanged 标题是否改变
 * @param unchangedPrefixBlocks 开头原样保留的顶层块数
 * @param unchangedSuffixBlocks 末尾原样保留的顶层块数，与开头不重叠
 * @param before 保存前的变化区间
 * @param after 保存后的变化区间
 */
@Builder
public record DocumentEditSummary(
    String title,
    boolean titleChanged,
    int unchangedPrefixBlocks,
    int unchangedSuffixBlocks,
    Span before,
    Span after) {
  /** 每侧最多展示的块数。 */
  private static final int MAX_BLOCKS = 3;

  /** 单块摘录的最大码点数。 */
  private static final int MAX_CODE_POINTS = 160;

  /** 只有正式操作、文档和结果哈希均一致时，才可把冻结候选当作已保存的内容。 */
  public static DocumentEditSummary verified(PreparedEdit edit, OperationReceipt receipt) {
    ContentEditPreview preview = edit.preview();
    if (!ProposalKind.DOCUMENT_EDIT.getCode().equals(receipt.action())
        || StringUtils.isAnyBlank(receipt.targetId(), receipt.operationId(), receipt.resultHash())
        || !receipt.resultHash().equals(preview.resultHash())
        || !receipt.targetId().equals(preview.documentId())
        || !receipt.operationId().equals(preview.operationId())
        || receipt.revision() != preview.baseRevision() + 1) {
      return null;
    }
    DocumentSnapshot original = edit.before();
    ProposedDocument saved = edit.candidate();
    List<EditorNode> left = original.content().editor().children();
    List<EditorNode> right = saved.content().editor().children();
    int limit = Math.min(left.size(), right.size());
    int start = 0;
    while (start < limit && left.get(start).equals(right.get(start))) {
      start++;
    }
    int suffix = 0;
    while (start + suffix < limit
        && left.get(left.size() - 1 - suffix).equals(right.get(right.size() - 1 - suffix))) {
      suffix++;
    }
    return DocumentEditSummary.builder()
        .title(saved.title())
        .titleChanged(!Objects.equals(original.title(), saved.title()))
        .unchangedPrefixBlocks(start)
        .unchangedSuffixBlocks(suffix)
        .before(span(left.subList(start, left.size() - suffix)))
        .after(span(right.subList(start, right.size() - suffix)))
        .build();
  }

  private static Span span(List<EditorNode> nodes) {
    List<Block> excerpts =
        nodes.stream().limit(MAX_BLOCKS).map(DocumentEditSummary::excerpt).toList();
    return new Span(nodes.size(), excerpts, nodes.size() > excerpts.size());
  }

  private static Block excerpt(EditorNode node) {
    StringBuilder text = new StringBuilder();
    node.appendPlainText(text);
    int end =
        text.offsetByCodePoints(
            0, Math.min(MAX_CODE_POINTS, text.codePointCount(0, text.length())));
    return new Block(node.type().getCode(), text.substring(0, end), end < text.length());
  }

  /**
   * 变化区间。
   * @param blockCount 顶层块总数
   * @param blocks 开头几个块的摘录
   * @param truncated 是否省略了其余块
   */
  public record Span(int blockCount, List<Block> blocks, boolean truncated) {}

  /**
   * 保留表格的行、列分隔符。
   * @param type 原生块类型
   * @param text 纯文本摘录
   * @param truncated 是否截短文本
   */
  public record Block(String type, String text, boolean truncated) {}
}
