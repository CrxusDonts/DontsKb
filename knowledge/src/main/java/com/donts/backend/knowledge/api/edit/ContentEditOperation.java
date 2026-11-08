package com.donts.backend.knowledge.api.edit;

import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import java.util.List;
import java.util.Map;

/**
 * 公开语义操作；动态属性仅停留在此协议边界，编译后仍为具体原生节点。
 */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
  @JsonSubTypes.Type(value = ContentEditOperation.Insert.class, name = "insert_blocks"),
  @JsonSubTypes.Type(value = ContentEditOperation.Replace.class, name = "replace_block"),
  @JsonSubTypes.Type(value = ContentEditOperation.Content.class, name = "set_content"),
  @JsonSubTypes.Type(value = ContentEditOperation.Attributes.class, name = "set_attributes"),
  @JsonSubTypes.Type(value = ContentEditOperation.Text.class, name = "replace_text"),
  @JsonSubTypes.Type(value = ContentEditOperation.Move.class, name = "move_blocks"),
  @JsonSubTypes.Type(value = ContentEditOperation.Delete.class, name = "delete_blocks")
})
public sealed interface ContentEditOperation {
  /**
   * 插入原生块或Markdown，二者恰有一项。
   *
   * @param parentBlockId 父块，null为根
   * @param beforeBlockId 插入锚点，null为末尾
   * @param nodes         完整原生节点
   * @param markdown      交换文字
   */
  record Insert(String parentBlockId, String beforeBlockId, List<EditorNode> nodes, String markdown)
      implements ContentEditOperation {}

  /**
   * 替换一个块并保持目标身份。
   *
   * @param blockId 目标块
   * @param node    相同blockId的新节点
   */
  record Replace(String blockId, EditorNode node) implements ContentEditOperation {}

  /**
   * 保留属性与身份，仅替换子内容。
   *
   * @param blockId 目标块
   * @param content 必填的非null新子节点集合，可为空集合
   */
  record Content(String blockId, List<EditorNode> content) implements ContentEditOperation {}

  /**
   * 原生属性补丁，禁止修改blockId。
   *
   * @param blockId    目标块
   * @param attributes 属性补丁，null值遵循原生schema
   */
  record Attributes(String blockId, Map<String, Object> attributes)
      implements ContentEditOperation {}

  /**
   * 文本块中按不重叠匹配替换，保留外围marks。
   *
   * @param blockId             目标文本块
   * @param text                非空匹配文字
   * @param replacement         替换文字，可为空
   * @param expectedOccurrences 预期出现次数，缺省1
   */
  record Text(String blockId, String text, String replacement, Integer expectedOccurrences)
      implements ContentEditOperation {}

  /**
   * 有序移动互不重叠的子树。
   *
   * @param blockIds      块身份集合
   * @param parentBlockId 目标父块，null为根
   * @param beforeBlockId 目标锚点，null为末尾
   */
  record Move(List<String> blockIds, String parentBlockId, String beforeBlockId)
      implements ContentEditOperation {}

  /**
   * 删除互不重叠的完整子树。
   *
   * @param blockIds 要删除的块身份
   */
  record Delete(List<String> blockIds) implements ContentEditOperation {}
}
