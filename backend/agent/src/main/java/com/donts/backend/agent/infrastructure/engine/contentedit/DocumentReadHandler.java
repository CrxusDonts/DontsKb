package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;

/** 负责 {@code read_doc} 工具的 Schema 定义及 markdown / outline / block 三视图有界读取执行。 */
final class DocumentReadHandler {
  /** 字段常量：文档 ID。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 字段常量：读取模式。 */
  private static final String FIELD_MODE = "mode";

  /** 字段常量：目标块 ID。 */
  private static final String FIELD_BLOCK_ID = "blockId";

  /** 字段常量：分页偏移。 */
  private static final String FIELD_OFFSET = "offset";

  /** 字段常量：Markdown 模式名。 */
  private static final String MODE_MARKDOWN = "markdown";

  /** 字段常量：分页截断标志。 */
  private static final String FIELD_TRUNCATED = "truncated";

  /** 字段常量：下一页偏移。 */
  private static final String FIELD_NEXT_OFFSET = "nextOffset";

  /** 错误码：入参非法。 */
  private static final String CODE_INVALID_ARGUMENT = "invalid_argument";

  /** 错误码：文档或块不存在。 */
  private static final String CODE_NOT_FOUND = "not_found";

  private DocumentReadHandler() {}

  /** 构造 {@code read_doc} 工具元数据定义。 */
  static ToolBase.Builder definition() {
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_DOCUMENT_ID, ToolSchemas.described(ToolSchemas.string(), "要读取的知识文档 ID"));
    properties.put(
        FIELD_MODE,
        ToolSchemas.described(
            ToolSchemas.stringEnum(List.of(MODE_MARKDOWN, "outline", "block")),
            "读取视图：markdown（默认，含修订与正文）、outline（块 ID 大纲）或 block（单块详情）"));
    properties.put(
        FIELD_BLOCK_ID, ToolSchemas.described(ToolSchemas.string(), "mode=block 时的目标块 ID"));
    properties.put(
        FIELD_OFFSET, ToolSchemas.described(ToolSchemas.integerMin(0), "字符分页偏移量（UTF-16），默认 0"));
    return ToolBase.builder()
        .name(AgentToolNames.READ_DOC)
        .description("读取本人知识文档的当前修订号、标题与有界正文（16 KiB 分页），支持 markdown/outline/block 视图。")
        .readOnly(true)
        .concurrencySafe(true)
        .inputSchema(ToolSchemas.object(properties, List.of(FIELD_DOCUMENT_ID)));
  }

  /** 执行 {@code read_doc} 并返回 16 KiB 有界结构化 JSON 结果。 */
  static ToolResultBlock execute(
      KnowledgeApi knowledge,
      ConversationDocumentReads documentReads,
      RunLease lease,
      ToolCallParam param) {
    String callId = param.getToolUseBlock().getId();
    Map<String, Object> input = param.getInput() == null ? Map.of() : param.getInput();
    String documentId = optionalString(input, FIELD_DOCUMENT_ID);
    if (StringUtils.isBlank(documentId)) {
      return errorBlock(callId, CODE_INVALID_ARGUMENT, "documentId 不能为空。");
    }
    String effectiveMode =
        StringUtils.defaultIfBlank(
            StringUtils.stripToNull(optionalString(input, FIELD_MODE)), MODE_MARKDOWN);
    int offset = optionalInt(input, FIELD_OFFSET, 0);
    if (offset < 0) {
      return errorBlock(callId, CODE_INVALID_ARGUMENT, "offset 不能为负数。");
    }
    KnowledgeApi.DocumentSnapshot snapshot;
    try {
      snapshot = knowledge.readSnapshot(lease.ownerId(), documentId.strip());
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.NOT_FOUND) {
        return errorBlock(callId, CODE_NOT_FOUND, "文档不存在或无权访问：" + documentId);
      }
      throw failure;
    }
    String handle =
        documentReads == null
            ? null
            : documentReads.record(lease, snapshot.id(), snapshot.title(), snapshot.revision());
    Map<String, Object> payload = new LinkedHashMap<>();
    if (StringUtils.isNotBlank(handle)) {
      payload.put("handle", handle);
    }
    payload.put(FIELD_DOCUMENT_ID, snapshot.id());
    payload.put("title", snapshot.title());
    payload.put("revision", snapshot.revision());
    payload.put(FIELD_MODE, effectiveMode);

    ToolResultBlock error =
        switch (effectiveMode) {
          case "outline" -> fillOutline(snapshot, offset, payload);
          case "block" -> fillBlock(callId, snapshot, input, offset, payload);
          case MODE_MARKDOWN -> fillMarkdown(knowledge, snapshot, offset, payload);
          default ->
              errorBlock(callId, CODE_INVALID_ARGUMENT, "mode 仅支持 markdown / outline / block。");
        };
    if (error != null) {
      return error;
    }
    return ToolResultBlock.text(JsonUtils.toJson(payload))
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(callId, AgentToolNames.READ_DOC);
  }

  private static ToolResultBlock fillOutline(
      KnowledgeApi.DocumentSnapshot snapshot, int offset, Map<String, Object> payload) {
    List<EditorNode> blocks =
        flatten(snapshot.content().editor()).stream().filter(n -> n.blockId() != null).toList();
    int start = Math.min(offset, blocks.size());
    int end = Math.min(start + 64, blocks.size());
    List<Map<String, Object>> outline = new ArrayList<>(end - start);
    for (EditorNode node : blocks.subList(start, end)) {
      outline.add(
          Map.of(
              FIELD_BLOCK_ID,
              node.blockId(),
              "type",
              node.type().getCode(),
              "excerpt",
              excerpt(node)));
    }
    payload.put("blocks", outline);
    payload.put("totalBlocks", blocks.size());
    if (end < blocks.size()) {
      payload.put(FIELD_TRUNCATED, true);
      payload.put(FIELD_NEXT_OFFSET, end);
    }
    return null;
  }

  private static ToolResultBlock fillBlock(
      String callId,
      KnowledgeApi.DocumentSnapshot snapshot,
      Map<String, Object> input,
      int offset,
      Map<String, Object> payload) {
    String blockId = optionalString(input, FIELD_BLOCK_ID);
    if (StringUtils.isBlank(blockId)) {
      return errorBlock(callId, CODE_INVALID_ARGUMENT, "mode=block 必须提供 blockId。");
    }
    EditorNode target =
        flatten(snapshot.content().editor()).stream()
            .filter(n -> blockId.strip().equals(n.blockId()))
            .findFirst()
            .orElse(null);
    if (target == null) {
      return errorBlock(callId, CODE_NOT_FOUND, "未找到块：" + blockId);
    }
    BoundedToolOutput.TextSlice slice =
        BoundedToolOutput.readText(JsonUtils.toJson(target), offset);
    payload.put(FIELD_BLOCK_ID, target.blockId());
    payload.put("type", target.type().getCode());
    payload.put("content", slice.text());
    if (slice.truncated()) {
      payload.put(FIELD_TRUNCATED, true);
      payload.put("totalChars", slice.totalChars());
      payload.put(FIELD_NEXT_OFFSET, slice.nextOffset());
    }
    return null;
  }

  private static ToolResultBlock fillMarkdown(
      KnowledgeApi knowledge,
      KnowledgeApi.DocumentSnapshot snapshot,
      int offset,
      Map<String, Object> payload) {
    String markdown = knowledge.renderMarkdown(snapshot.content()).markdown();
    BoundedToolOutput.TextSlice slice = BoundedToolOutput.readText(markdown, offset);
    payload.put("content", slice.text());
    payload.put("totalChars", slice.totalChars());
    if (slice.truncated()) {
      payload.put(FIELD_TRUNCATED, true);
      payload.put(FIELD_NEXT_OFFSET, slice.nextOffset());
    }
    return null;
  }

  private static ToolResultBlock errorBlock(String callId, String code, String message) {
    String json = JsonUtils.toJson(Map.of("status", "error", "code", code, "message", message));
    return ToolResultBlock.text(json)
        .withState(ToolResultState.ERROR)
        .withIdAndName(callId, AgentToolNames.READ_DOC);
  }

  private static String optionalString(Map<String, Object> map, String key) {
    Object val = map.get(key);
    return val instanceof String text ? text : null;
  }

  private static int optionalInt(Map<String, Object> map, String key, int defaultValue) {
    Object val = map.get(key);
    return val instanceof Number num ? num.intValue() : defaultValue;
  }

  private static List<EditorNode> flatten(EditorNode root) {
    ArrayDeque<EditorNode> stack = new ArrayDeque<>();
    List<EditorNode> out = new ArrayList<>();
    stack.push(root);
    while (!stack.isEmpty()) {
      EditorNode current = stack.pop();
      out.add(current);
      for (int i = current.children().size() - 1; i >= 0; i--) {
        stack.push(current.children().get(i));
      }
    }
    return out;
  }

  private static String excerpt(EditorNode node) {
    StringBuilder sb = new StringBuilder();
    node.appendPlainText(sb);
    String text = StringUtils.normalizeSpace(sb.toString());
    int end = Math.min(text.length(), 96);
    if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    return text.substring(0, end);
  }
}
