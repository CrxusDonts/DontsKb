package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * 冻结的新建页面输入；确认时从同一输入构造相同原生正文，不解释 Markdown 格式。
 *
 * @param operationId   服务端生成的稳定创建操作 UUID
 * @param title         用户批准的标题，1到200个码点
 * @param markdown      供预览的Markdown；无原生候选时沿原纯文本分段规则
 * @param nativeContent 已校验并冻结的原生候选；有值时确认不得重新解释Markdown
 */
public record CreateProposalContent(
    String operationId, String title, String markdown, DocumentContent nativeContent) {
  public CreateProposalContent(String operationId, String title, String markdown) {
    this(operationId, title, markdown, null);
  }

  public CreateProposalContent {
    if (title == null
        || title.isBlank()
        || title.codePointCount(0, title.length()) > 200
        || !StandardCharsets.UTF_8.newEncoder().canEncode(title)
        || title.codePoints().anyMatch(Character::isISOControl)
        || markdown == null
        || (nativeContent == null
            && (markdown.isBlank() || markdown.codePointCount(0, markdown.length()) > 20000))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    title = title.strip();
    try {
      UUID.fromString(operationId);
    } catch (RuntimeException e) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 按空行拆段；段落身份随冻结操作保持稳定，单换行和格式符号原样保留。
   */
  public DocumentContent content() {
    if (nativeContent != null) {
      return nativeContent;
    }
    String normalized = markdown.replace("\r\n", "\n").replace('\r', '\n');
    List<EditorNode> nodes = new ArrayList<>();
    StringBuilder paragraph = new StringBuilder();
    for (String line : normalized.split("\n", -1)) {
      if (line.isBlank()) {
        appendParagraph(nodes, paragraph);
      } else {
        if (!paragraph.isEmpty()) {
          paragraph.append('\n');
        }
        paragraph.append(line);
      }
    }
    appendParagraph(nodes, paragraph);
    return new DocumentContent(4, new DocNode(nodes));
  }

  private void appendParagraph(List<EditorNode> nodes, StringBuilder paragraph) {
    if (paragraph.isEmpty()) {
      return;
    }
    String blockId =
        UUID.nameUUIDFromBytes((operationId + ":" + nodes.size()).getBytes(StandardCharsets.UTF_8))
            .toString();
    nodes.add(new ParagraphNode(blockId, List.of(new TextNode(paragraph.toString(), null))));
    paragraph.setLength(0);
  }
}
