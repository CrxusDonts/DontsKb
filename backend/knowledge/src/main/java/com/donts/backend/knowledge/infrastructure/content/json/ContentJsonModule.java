package com.donts.backend.knowledge.infrastructure.content.json;

import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import tools.jackson.databind.module.SimpleModule;

/**
 * 仅适配领域节点与Tiptap协议，供统一JsonUtils在创建不可变mapper时发现。
 */
public final class ContentJsonModule extends SimpleModule {
  public ContentJsonModule() {
    super("knowledge-content");
    addSerializer(EditorNode.class, new EditorNodeSerializer());
    addDeserializer(EditorNode.class, new EditorNodeDeserializer());
  }
}
