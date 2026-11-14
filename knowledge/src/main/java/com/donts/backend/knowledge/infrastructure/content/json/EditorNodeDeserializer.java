package com.donts.backend.knowledge.infrastructure.content.json;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.content.TiptapWireKeys;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import java.util.*;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.deser.std.StdDeserializer;

/**
 * 有界后序解码原生协议，避免多态节点递归构造先耗尽Java调用栈。
 */
final class EditorNodeDeserializer extends StdDeserializer<EditorNode> {
  /**
   * 节点仅接受公开协议字段，不能因自定义解码绕过统一严格JSON输入。
   */
  /**
   * 节点协议允许的全部字段。
   */
  private static final Set<String> FIELDS =
      Set.of(
          TiptapWireKeys.TYPE,
          TiptapWireKeys.ATTRS,
          TiptapWireKeys.TEXT,
          TiptapWireKeys.CONTENT,
          TiptapWireKeys.MARKS);

  EditorNodeDeserializer() {
    super(EditorNode.class);
  }

  @Override
  public EditorNode deserialize(JsonParser parser, DeserializationContext context) {
    JsonNode root = context.readTree(parser);
    ArrayDeque<Frame> pending = new ArrayDeque<>();
    Map<JsonNode, EditorNode> decoded = new IdentityHashMap<>();
    pending.push(new Frame(root, 0, false));
    int count = 0;
    while (!pending.isEmpty()) {
      Frame frame = pending.pop();
      JsonNode json = frame.json();
      if (!frame.expanded()) {
        if (++count > EditorContent.MAX_NODES || frame.depth() > EditorContent.MAX_DEPTH) {
          throw invalid();
        }
        if (!json.isObject() || !FIELDS.containsAll(json.propertyNames())) {
          throw invalid();
        }
        JsonNode children = json.get(TiptapWireKeys.CONTENT);
        if (children != null && !children.isNull() && !children.isArray()) {
          throw invalid();
        }
        pending.push(new Frame(json, frame.depth(), true));
        if (children != null && children.isArray()) {
          if (children.size() > EditorContent.MAX_NODES - count) {
            throw invalid();
          }
          for (int index = children.size() - 1; index >= 0; index--) {
            pending.push(new Frame(children.get(index), frame.depth() + 1, false));
          }
        }
        continue;
      }
      // 子对象先完成类型化与自身校验，再交给父节点验证直接子结构。
      decoded.put(json, decodeNode(json, decoded, context));
    }
    return decoded.get(root);
  }

  /**
   * 全部子对象已经解码后转换一个节点；不承担遍历或递归预算。
   */
  private EditorNode decodeNode(
      JsonNode json, Map<JsonNode, EditorNode> decoded, DeserializationContext context) {
    JsonNode childrenJson = json.get(TiptapWireKeys.CONTENT);
    List<EditorNode> children = null;
    if (childrenJson != null && !childrenJson.isNull()) {
      children = new ArrayList<>(childrenJson.size());
      for (JsonNode child : childrenJson) {
        children.add(decoded.remove(child));
      }
    }
    JsonNode attributesJson = json.get(TiptapWireKeys.ATTRS);
    Map<String, Object> attributes = null;
    if (attributesJson != null && !attributesJson.isNull()) {
      if (!attributesJson.isObject()) {
        throw invalid();
      }
      attributes =
          context.readTreeAsValue(
              attributesJson,
              context
                  .getTypeFactory()
                  .constructMapType(LinkedHashMap.class, String.class, Object.class));
    }
    JsonNode marksJson = json.get(TiptapWireKeys.MARKS);
    List<EditorMark> marks = null;
    if (marksJson != null && !marksJson.isNull()) {
      if (!marksJson.isArray()) {
        throw invalid();
      }
      marks =
          context.readTreeAsValue(
              marksJson,
              context.getTypeFactory().constructCollectionType(List.class, EditorMark.class));
    }
    return TiptapNodes.node(
        text(json.get(TiptapWireKeys.TYPE)),
        attributes,
        text(json.get(TiptapWireKeys.TEXT)),
        children,
        marks);
  }

  private String text(JsonNode value) {
    if (value == null || value.isNull()) {
      return null;
    }
    if (!value.isString()) {
      throw invalid();
    }
    return value.asString();
  }

  private BusinessException invalid() {
    return new BusinessException(ErrorCode.INVALID_INPUT);
  }

  /**
   * 后序遍历中的协议对象及节点深度，未展开帧负责预算与输入形状检查。
   *
   * @param json     原始节点对象
   * @param depth    根节点为零的深度
   * @param expanded 是否已经安排全部子节点解码
   */
  private record Frame(JsonNode json, int depth, boolean expanded) {}
}
