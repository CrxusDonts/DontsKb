package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HorizontalRuleNode;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.TextBlock;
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
  /** 大纲单页默认返回块数。 */
  private static final int DEFAULT_OUTLINE_LIMIT = 64;

  /** 大纲单页最多允许返回的块数。 */
  private static final int MAX_OUTLINE_LIMIT = 128;

  /** 大纲摘要最大 UTF-16 字符数。 */
  private static final int MAX_EXCERPT_CHARS = 96;

  /** 字段常量：文档 ID。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 字段常量：读取模式。 */
  private static final String FIELD_MODE = "mode";

  /** 字段常量：目标块 ID。 */
  private static final String FIELD_BLOCK_ID = "blockId";

  /** 字段常量：父容器块 ID。 */
  private static final String FIELD_PARENT_BLOCK_ID = "parentBlockId";

  /** 字段常量：分页偏移。 */
  private static final String FIELD_OFFSET = "offset";

  /** 字段常量：大纲单页上限。 */
  private static final String FIELD_LIMIT = "limit";

  /** 字段常量：文档或块标题。 */
  private static final String FIELD_TITLE = "title";

  /** 字段常量：节点类型编码。 */
  private static final String FIELD_TYPE = "type";

  /** 字段常量：块摘要文本。 */
  private static final String FIELD_EXCERPT = "excerpt";

  /** 字段常量：直接子块数量。 */
  private static final String FIELD_CHILD_COUNT = "childCount";

  /** 字段常量：正文或块 JSON 内容。 */
  private static final String FIELD_CONTENT = "content";

  /** 字段常量：总字符数。 */
  private static final String FIELD_TOTAL_CHARS = "totalChars";

  /** 字段常量：分页截断标志。 */
  private static final String FIELD_TRUNCATED = "truncated";

  /** 字段常量：下一页偏移。 */
  private static final String FIELD_NEXT_OFFSET = "nextOffset";

  /** 字段常量：块类别（如 drawio 或 callout 类别）。 */
  private static final String FIELD_KIND = "kind";

  /** 字段常量：作品补充说明。 */
  private static final String FIELD_CAPTION = "caption";

  /** 字段常量：附件或图片文件名。 */
  private static final String FIELD_FILENAME = "filename";

  /** 字段常量：附件或图片 MIME 类型。 */
  private static final String FIELD_MIME_TYPE = "mimeType";

  /** 字段常量：附件字节数。 */
  private static final String FIELD_SIZE = "size";

  /** 字段常量：图片替代文本。 */
  private static final String FIELD_ALT = "alt";

  /** 字段常量：标题级别。 */
  private static final String FIELD_LEVEL = "level";

  /** 字段常量：代码块语言。 */
  private static final String FIELD_LANGUAGE = "language";

  /** 读取模式：Markdown 全文。 */
  private static final String MODE_MARKDOWN = "markdown";

  /** 读取模式：块大纲。 */
  private static final String MODE_OUTLINE = "outline";

  /** 读取模式：单块详情。 */
  private static final String MODE_BLOCK = "block";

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
            ToolSchemas.stringEnum(List.of(MODE_MARKDOWN, MODE_OUTLINE, MODE_BLOCK)),
            "读取视图：markdown（默认，含修订与正文）、outline（顶层块或指定容器子块大纲）或 block（单块完整结构与嵌入式资产内容）"));
    properties.put(
        FIELD_BLOCK_ID, ToolSchemas.described(ToolSchemas.string(), "mode=block 时的目标块 ID"));
    properties.put(
        FIELD_PARENT_BLOCK_ID,
        ToolSchemas.described(
            ToolSchemas.string(), "mode=outline 时可选，指定容器块 ID 以仅返回其直接子块（省略时仅返回文档顶层块）"));
    properties.put(
        FIELD_OFFSET,
        ToolSchemas.described(
            ToolSchemas.integerMin(0),
            "分页偏移量：mode=markdown 与 mode=block 为 UTF-16 字符偏移（续读长正文或块源码），mode=outline 为块索引偏移，默认 0"));
    properties.put(
        FIELD_LIMIT,
        ToolSchemas.described(
            ToolSchemas.integerRange(1, MAX_OUTLINE_LIMIT),
            "mode=outline 时单页最多返回的块数量（1～128，默认 64）"));
    return ToolBase.builder()
        .name(AgentToolNames.READ_DOC)
        .description(
            "读取本人知识文档的当前修订号、标题与有界正文（16 KiB 分页）。支持三种视图：markdown（默认全文）、outline（默认仅顶层块，传 parentBlockId 可下钻容器子块）与 block（单块详情，自动加载 htmlEmbed/diagram/文本 attachment 源码及支持视觉时的 assetImage 预览）。")
        .readOnly(true)
        .concurrencySafe(true)
        .inputSchema(ToolSchemas.object(properties, List.of(FIELD_DOCUMENT_ID)));
  }

  /** 执行 {@code read_doc} 并返回 16 KiB 有界结构化 JSON 结果（视觉图片块可附带 {@code ImageBlock}）。 */
  static ToolResultBlock execute(
      KnowledgeApi knowledge,
      ConversationDocumentReads documentReads,
      AssetApi assets,
      RunLease lease,
      boolean visionSupported,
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
    // 1. 按当前租约归属读取文档快照，并将已读事实登记到会话工作集。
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
    payload.put(FIELD_TITLE, snapshot.title());
    payload.put("revision", snapshot.revision());
    payload.put(FIELD_MODE, effectiveMode);

    // 2. 按视图模式分派执行：markdown 渲染全文、outline 返回单层块大纲、block 返回单块与资产内容。
    return switch (effectiveMode) {
      case MODE_OUTLINE -> executeOutline(callId, snapshot, input, offset, payload);
      case MODE_BLOCK ->
          executeBlock(callId, assets, lease, visionSupported, snapshot, input, offset, payload);
      case MODE_MARKDOWN -> executeMarkdown(callId, knowledge, snapshot, offset, payload);
      default -> errorBlock(callId, CODE_INVALID_ARGUMENT, "mode 仅支持 markdown / outline / block。");
    };
  }

  private static ToolResultBlock executeOutline(
      String callId,
      KnowledgeApi.DocumentSnapshot snapshot,
      Map<String, Object> input,
      int offset,
      Map<String, Object> payload) {
    int rawLimit = optionalInt(input, FIELD_LIMIT, DEFAULT_OUTLINE_LIMIT);
    if (rawLimit < 1) {
      return errorBlock(callId, CODE_INVALID_ARGUMENT, "limit 必须大于 0。");
    }
    int effectiveLimit = Math.min(rawLimit, MAX_OUTLINE_LIMIT);
    String parentBlockId = StringUtils.stripToNull(optionalString(input, FIELD_PARENT_BLOCK_ID));
    EditorNode root = snapshot.content().editor();
    List<EditorNode> blocks;
    if (parentBlockId == null) {
      blocks = directBlockChildren(root);
    } else {
      EditorNode parent = findBlockById(root, parentBlockId);
      if (parent == null) {
        return errorBlock(callId, CODE_NOT_FOUND, "未找到父块：" + parentBlockId);
      }
      payload.put(FIELD_PARENT_BLOCK_ID, parent.blockId());
      blocks = directBlockChildren(parent);
    }
    int start = Math.min(offset, blocks.size());
    int end = Math.min(start + effectiveLimit, blocks.size());
    List<Map<String, Object>> outline = new ArrayList<>(end - start);
    for (EditorNode node : blocks.subList(start, end)) {
      outline.add(outlineEntry(node));
    }
    boolean truncated = end < blocks.size();
    payload.put("blocks", outline);
    payload.put("totalBlocks", blocks.size());
    payload.put("returned", outline.size());
    payload.put(FIELD_TRUNCATED, truncated);
    if (truncated) {
      payload.put(FIELD_NEXT_OFFSET, end);
    }
    return successText(callId, payload);
  }

  private static ToolResultBlock executeBlock(
      String callId,
      AssetApi assets,
      RunLease lease,
      boolean visionSupported,
      KnowledgeApi.DocumentSnapshot snapshot,
      Map<String, Object> input,
      int offset,
      Map<String, Object> payload) {
    String blockId = optionalString(input, FIELD_BLOCK_ID);
    if (StringUtils.isBlank(blockId)) {
      return errorBlock(callId, CODE_INVALID_ARGUMENT, "mode=block 必须提供 blockId。");
    }
    EditorNode target = findBlockById(snapshot.content().editor(), blockId.strip());
    if (target == null) {
      return errorBlock(callId, CODE_NOT_FOUND, "未找到块：" + blockId);
    }
    // 1. 先加载资产关联块的源码或视觉图片，再写入块自身元数据 JSON。
    DocumentBlockAssetReader.BlockAssetPayload assetPayload =
        DocumentBlockAssetReader.read(assets, lease.ownerId(), target, offset, visionSupported);
    int contentOffset = DocumentBlockAssetReader.usesOffsetForAssetSource(target) ? 0 : offset;
    BoundedToolOutput.TextSlice slice =
        BoundedToolOutput.readText(JsonUtils.toJson(target), contentOffset);
    payload.put(FIELD_BLOCK_ID, target.blockId());
    payload.put(FIELD_TYPE, target.type().getCode());
    payload.put(FIELD_CONTENT, slice.text());
    if (slice.truncated()) {
      payload.put(FIELD_TRUNCATED, true);
      payload.put(FIELD_TOTAL_CHARS, slice.totalChars());
      payload.put(FIELD_NEXT_OFFSET, slice.nextOffset());
    }
    payload.putAll(assetPayload.fields());

    // 2. 若图片块在视觉模式下生成了压缩预览，则以 [TextBlock, ImageBlock] 复合结果返回。
    if (assetPayload.imageBlock() != null) {
      TextBlock summaryBlock = TextBlock.builder().text(JsonUtils.toJson(payload)).build();
      List<ContentBlock> output = new ArrayList<>(2);
      output.add(summaryBlock);
      output.add(assetPayload.imageBlock());
      return ToolResultBlock.of(output)
          .withState(ToolResultState.SUCCESS)
          .withIdAndName(callId, AgentToolNames.READ_DOC);
    }
    return successText(callId, payload);
  }

  private static ToolResultBlock executeMarkdown(
      String callId,
      KnowledgeApi knowledge,
      KnowledgeApi.DocumentSnapshot snapshot,
      int offset,
      Map<String, Object> payload) {
    String markdown = knowledge.renderMarkdown(snapshot.content()).markdown();
    BoundedToolOutput.TextSlice slice = BoundedToolOutput.readText(markdown, offset);
    payload.put(FIELD_CONTENT, slice.text());
    payload.put(FIELD_TOTAL_CHARS, slice.totalChars());
    if (slice.truncated()) {
      payload.put(FIELD_TRUNCATED, true);
      payload.put(FIELD_NEXT_OFFSET, slice.nextOffset());
    }
    return successText(callId, payload);
  }

  private static Map<String, Object> outlineEntry(EditorNode node) {
    Map<String, Object> entry = new LinkedHashMap<>();
    entry.put(FIELD_BLOCK_ID, node.blockId());
    entry.put(FIELD_TYPE, node.type().getCode());
    switch (node) {
      case HtmlEmbedNode html -> fillHtmlEmbedOutline(html, entry);
      case DiagramNode diagram -> fillDiagramOutline(diagram, entry);
      case AttachmentNode attachment -> fillAttachmentOutline(attachment, entry);
      case AssetImageNode image -> fillAssetImageOutline(image, entry);
      case HeadingNode heading -> {
        entry.put(FIELD_EXCERPT, plainTextExcerpt(heading));
        entry.put(FIELD_LEVEL, heading.level());
      }
      case CodeBlockNode code -> {
        entry.put(FIELD_EXCERPT, plainTextExcerpt(code));
        putIfNotBlank(
            entry, FIELD_LANGUAGE, StringUtils.stripToNull(code.attributes().language().value()));
      }
      case CalloutNode callout -> {
        entry.put(FIELD_EXCERPT, plainTextExcerpt(callout));
        putIfNotBlank(
            entry, FIELD_KIND, StringUtils.stripToNull(callout.attributes().kind().value()));
      }
      case HorizontalRuleNode ignored -> entry.put(FIELD_EXCERPT, "---");
      default -> entry.put(FIELD_EXCERPT, plainTextExcerpt(node));
    }
    int childCount = directBlockChildren(node).size();
    if (childCount > 0) {
      entry.put(FIELD_CHILD_COUNT, childCount);
    }
    return entry;
  }

  private static void fillHtmlEmbedOutline(HtmlEmbedNode html, Map<String, Object> entry) {
    String title = StringUtils.stripToNull(html.attributes().title().value());
    String caption = StringUtils.stripToNull(html.attributes().caption().value());
    String filename = StringUtils.stripToNull(html.attributes().filename().value());
    StringBuilder label = new StringBuilder("[HTML 嵌入]");
    if (title != null) {
      label.append(' ').append(title);
    }
    if (caption != null) {
      label.append(title == null ? " " : " - ").append(caption);
    }
    if (title == null && caption == null && filename != null) {
      label.append(' ').append(filename);
    }
    entry.put(FIELD_EXCERPT, truncateExcerpt(label.toString()));
    putIfNotBlank(entry, FIELD_TITLE, title);
    putIfNotBlank(entry, FIELD_CAPTION, caption);
  }

  private static void fillDiagramOutline(DiagramNode diagram, Map<String, Object> entry) {
    String title = StringUtils.stripToNull(diagram.attributes().title().value());
    String label = title == null ? "[DrawIO 图表]" : "[DrawIO 图表] " + title;
    entry.put(FIELD_EXCERPT, truncateExcerpt(label));
    entry.put(FIELD_KIND, "drawio");
    putIfNotBlank(entry, FIELD_TITLE, title);
  }

  private static void fillAttachmentOutline(AttachmentNode attachment, Map<String, Object> entry) {
    String filename = StringUtils.stripToNull(attachment.attributes().filename().value());
    String mimeType = StringUtils.stripToNull(attachment.attributes().mimeType().value());
    Long size = attachment.attributes().size().value();
    String label = filename == null ? "[附件]" : "[附件] " + filename;
    entry.put(FIELD_EXCERPT, truncateExcerpt(label));
    putIfNotBlank(entry, FIELD_FILENAME, filename);
    putIfNotBlank(entry, FIELD_MIME_TYPE, mimeType);
    if (size != null) {
      entry.put(FIELD_SIZE, size);
    }
  }

  private static void fillAssetImageOutline(AssetImageNode image, Map<String, Object> entry) {
    String alt = StringUtils.stripToNull(image.attributes().alt().value());
    String filename = StringUtils.stripToNull(image.attributes().filename().value());
    String mimeType = StringUtils.stripToNull(image.attributes().mimeType().value());
    String detail = alt != null ? alt : filename;
    String label = detail == null ? "[图片]" : "[图片] " + detail;
    entry.put(FIELD_EXCERPT, truncateExcerpt(label));
    putIfNotBlank(entry, FIELD_ALT, alt);
    putIfNotBlank(entry, FIELD_FILENAME, filename);
    putIfNotBlank(entry, FIELD_MIME_TYPE, mimeType);
  }

  private static List<EditorNode> directBlockChildren(EditorNode parent) {
    List<EditorNode> direct = new ArrayList<>();
    for (EditorNode child : parent.children()) {
      if (child.blockId() != null) {
        direct.add(child);
      }
    }
    return direct;
  }

  private static EditorNode findBlockById(EditorNode root, String targetBlockId) {
    ArrayDeque<EditorNode> stack = new ArrayDeque<>();
    stack.push(root);
    while (!stack.isEmpty()) {
      EditorNode current = stack.pop();
      if (targetBlockId.equals(current.blockId())) {
        return current;
      }
      List<EditorNode> children = current.children();
      for (int i = children.size() - 1; i >= 0; i--) {
        stack.push(children.get(i));
      }
    }
    return null;
  }

  private static ToolResultBlock successText(String callId, Map<String, Object> payload) {
    return ToolResultBlock.text(JsonUtils.toJson(payload))
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(callId, AgentToolNames.READ_DOC);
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

  private static void putIfNotBlank(Map<String, Object> target, String key, String value) {
    if (StringUtils.isNotBlank(value)) {
      target.put(key, value);
    }
  }

  private static String plainTextExcerpt(EditorNode node) {
    StringBuilder sb = new StringBuilder();
    node.appendPlainText(sb);
    return truncateExcerpt(sb.toString());
  }

  private static String truncateExcerpt(String raw) {
    String text = StringUtils.normalizeSpace(raw);
    int end = Math.min(text.length(), MAX_EXCERPT_CHARS);
    if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    return text.substring(0, end);
  }
}
