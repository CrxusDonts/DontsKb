package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.IndexedWorkRef;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 将 Markdown 输入（内联正文或工作区文件路径）编译为版本化 Tiptap {@link DocumentContent}：
 * 负责非代码区材料引用 {@code dontskb-material:<handle|id>} 替换、分段解析，以及将内联图源与标记委托给 {@link DocumentMediaResolver}。
 */
@Component
public class DocumentMarkdownCompiler {
  /** 沙箱 Markdown 读取上限（512 KiB）。 */
  private static final int MAX_SANDBOX_MARKDOWN_BYTES = 512 * 1024;

  /** 材料链接前缀标识。 */
  private static final String MATERIAL_SCHEME = MaterialCitationCanonicalizer.MATERIAL_SCHEME;

  /** 内联代码块语言：drawio。 */
  private static final String LANG_DRAWIO = "drawio";

  /** 会话级收集卡片引用查询上限。 */
  private static final int CAPTURE_REF_LOOKUP_LIMIT = 100;

  /** 非图片材料链接正则：[label](dontskb-material:<handle|uuid>)，与可引用短句柄规则保持一致。 */
  private static final Pattern MATERIAL_LINK =
      Pattern.compile("(?i)(?<!!)\\[([^\\]]+)\\]\\(dontskb-material:([0-9a-f-]+|[mdc][0-9]+)\\)");

  /** 独立行 DrawIO 原生标记：![alt](dontskb-diagram:<sourceAssetId>:<previewAssetId>)。 */
  private static final Pattern DIAGRAM_MARKER =
      Pattern.compile("^!\\[([^\\]]*)\\]\\(dontskb-diagram:([^:)\\s]+):([^)\\s]+)\\)$");

  /** 独立行 HTML 原生标记：![alt](dontskb-html:<assetId>(?externalResources=true|false)?)。 */
  private static final Pattern HTML_MARKER =
      Pattern.compile(
          "^!\\[([^\\]]*)\\]\\(dontskb-html:([^?)\\s]+)(?:\\?externalResources=(true|false))?\\)$");

  /** 独立行沙箱产物图片：![alt](outputs/...) 或 ![alt](/home/user/workspace/outputs/...)。 */
  private static final Pattern WORKSPACE_IMAGE_MARKER =
      Pattern.compile("^!\\[([^\\]]*)\\]\\(((?:/home/user/workspace/|\\./)?outputs/[^)\\s]+)\\)$");

  /** 围栏代码块起始正则（3 个及以上反引号或波浪线）。 */
  private static final Pattern FENCE_OPEN =
      Pattern.compile("^\\s*(`{3,}|~{3,})\\s*([^\\s`~]*)\\s*$");

  /** 知识库 Markdown 解析入口。 */
  private final KnowledgeApi knowledge;

  /** 任务冻结材料元数据查询端口（用于解析 sourceUrl）。 */
  private final TaskMaterialStore materialStore;

  /** 媒资与原生图表节点解析器。 */
  private final DocumentMediaResolver mediaResolver;

  /** 可选注入的会话存储端口，用于将材料短句柄（如 m1）解析为真实材料 UUID。 */
  private final ObjectProvider<ConversationStore> conversations;

  /** 可选注入的会话工作集事实端口，用于补齐跨轮次冻结材料的 sourceUrl。 */
  private final ObjectProvider<ConversationWorkingSetStore> workingSets;

  @Autowired
  public DocumentMarkdownCompiler(
      KnowledgeApi knowledge,
      TaskMaterialStore materialStore,
      DocumentMediaResolver mediaResolver,
      ObjectProvider<ConversationStore> conversations,
      ObjectProvider<ConversationWorkingSetStore> workingSets) {
    this.knowledge = knowledge;
    this.materialStore = materialStore;
    this.mediaResolver = mediaResolver;
    this.conversations = conversations;
    this.workingSets = workingSets;
  }

  public DocumentMarkdownCompiler(
      KnowledgeApi knowledge,
      TaskMaterialStore materialStore,
      DocumentMediaResolver mediaResolver) {
    this(knowledge, materialStore, mediaResolver, null, null);
  }

  /**
   * 校验并读取 Markdown 原始文本（内联正文或工作区路径二选一）。
   *
   * @param lease 当前运行租约
   * @param markdown 内联 Markdown 正文
   * @param sandboxPath 工作区 Markdown 相对路径
   * @param sandbox 可选沙箱句柄
   * @return 原始 Markdown 文本
   */
  public String resolveInput(
      RunLease lease, String markdown, String sandboxPath, SandboxFiles sandbox) {
    boolean hasMd = markdown != null && !markdown.isBlank();
    boolean hasPath = sandboxPath != null && !sandboxPath.isBlank();
    if (hasMd && hasPath) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "markdown 与 sandboxPath 不能同时提供。");
    }
    if (!hasMd && !hasPath) {
      throw AuthoringRejection.of(
          AuthoringRejection.CODE_INVALID_ARGUMENT, "必须提供非空 markdown 或 sandboxPath。");
    }
    if (hasMd) {
      return markdown;
    }
    return mediaResolver.readWorkspaceText(lease, sandboxPath, sandbox, MAX_SANDBOX_MARKDOWN_BYTES);
  }

  /**
   * 将 Markdown 编译为完整的版本化 {@link DocumentContent}。
   *
   * @param lease 当前运行租约
   * @param operationId 确定性操作标识
   * @param rawMarkdown 原始 Markdown 文本
   * @param sandbox 可选沙箱句柄
   * @param warnings 非阻断告警输出集合
   * @return 编译后的文档正文模型
   */
  public DocumentContent compileDocument(
      RunLease lease,
      String operationId,
      String rawMarkdown,
      SandboxFiles sandbox,
      Set<String> warnings) {
    String resolvedLinks = resolveMaterialLinks(lease, rawMarkdown);
    List<EditorNode> nodes = compileSegments(lease, operationId, resolvedLinks, sandbox, warnings);
    if (nodes.isEmpty()) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_INVALID_ARGUMENT, "文档正文不能为空。");
    }
    return new DocumentContent(4, new DocNode(nodes));
  }

  /**
   * 将局部 Markdown 片段（内联正文或工作区路径）编译为顶层节点列表。
   *
   * @param lease 当前运行租约
   * @param operationId 确定性操作标识
   * @param markdown 内联 Markdown
   * @param sandboxPath 工作区 Markdown 路径
   * @param sandbox 可选沙箱句柄
   * @param warnings 非阻断告警输出集合
   * @return 编译后的顶层块列表
   */
  public List<EditorNode> compileFragment(
      RunLease lease,
      String operationId,
      String markdown,
      String sandboxPath,
      SandboxFiles sandbox,
      Set<String> warnings) {
    String raw = resolveInput(lease, markdown, sandboxPath, sandbox);
    return compileDocument(lease, operationId, raw, sandbox, warnings).editor().children();
  }

  private String resolveMaterialLinks(RunLease lease, String markdown) {
    if (!StringUtils.containsIgnoreCase(markdown, MATERIAL_SCHEME)) {
      return markdown;
    }
    Map<String, String> urlsById = collectMaterialUrls(lease);
    if (urlsById.isEmpty()) {
      return markdown;
    }
    String[] lines = markdown.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
    StringBuilder out = new StringBuilder(markdown.length());
    String activeFence = null;
    for (int i = 0; i < lines.length; i++) {
      String line = lines[i];
      if (activeFence == null) {
        Matcher open = FENCE_OPEN.matcher(line);
        if (open.matches()) {
          activeFence = open.group(1);
          out.append(line);
        } else {
          out.append(replaceMaterialLinksInLine(line, urlsById));
        }
      } else {
        out.append(line);
        if (isFenceClose(line, activeFence)) {
          activeFence = null;
        }
      }
      if (i + 1 < lines.length) {
        out.append('\n');
      }
    }
    return out.toString();
  }

  private Map<String, String> collectMaterialUrls(RunLease lease) {
    Map<String, String> urlsById = new LinkedHashMap<>();
    Map<String, String> captureUrlsById = new LinkedHashMap<>();
    List<MaterialView> views = materialStore.materialViews(lease);
    if (views != null) {
      for (MaterialView view : views) {
        String url = extractMaterialUrl(view);
        if (url != null) {
          if (view.id() != null) {
            urlsById.put(view.id().toLowerCase(Locale.ROOT), url);
          }
          if (StringUtils.isNotBlank(view.captureId())) {
            captureUrlsById.putIfAbsent(view.captureId().toLowerCase(Locale.ROOT), url);
          }
        }
      }
    }
    addConversationMaterialUrls(lease, urlsById);
    addShortHandleAliases(lease, urlsById, captureUrlsById);
    return urlsById;
  }

  private void addConversationMaterialUrls(RunLease lease, Map<String, String> urlsById) {
    ConversationWorkingSetStore wsStore = workingSets == null ? null : workingSets.getIfAvailable();
    if (wsStore == null || lease.conversationId() == null) {
      return;
    }
    List<WorkRefSummary> facts = wsStore.materialFacts(lease.ownerId(), lease.conversationId());
    if (facts == null) {
      return;
    }
    for (WorkRefSummary fact : facts) {
      if (fact.ref() instanceof MaterialRef mat && StringUtils.isNotBlank(fact.sourceUrl())) {
        urlsById.putIfAbsent(mat.materialId().toLowerCase(Locale.ROOT), fact.sourceUrl().strip());
      }
    }
  }

  private void addShortHandleAliases(
      RunLease lease, Map<String, String> urlsById, Map<String, String> captureUrlsById) {
    ConversationStore convStore = conversations == null ? null : conversations.getIfAvailable();
    if (convStore == null || lease.conversationId() == null) {
      return;
    }
    Map<String, String> handles =
        convStore.findMaterialHandleMap(lease.ownerId(), lease.conversationId());
    if (handles != null) {
      for (Map.Entry<String, String> entry : handles.entrySet()) {
        String url = urlsById.get(entry.getValue().toLowerCase(Locale.ROOT));
        if (url != null) {
          urlsById.putIfAbsent(entry.getKey().toLowerCase(Locale.ROOT), url);
        }
      }
    }
    List<IndexedWorkRef> captureRefs =
        convStore.listIndexedReferences(
            lease.ownerId(),
            lease.conversationId(),
            null,
            WorkRefType.CAPTURE,
            CAPTURE_REF_LOOKUP_LIMIT);
    if (captureRefs != null) {
      for (IndexedWorkRef entry : captureRefs) {
        if (entry == null
            || StringUtils.isBlank(entry.handle())
            || entry.summary() == null
            || !(entry.summary().ref() instanceof CaptureRef cap)) {
          continue;
        }
        String url =
            StringUtils.isNotBlank(entry.summary().sourceUrl())
                ? entry.summary().sourceUrl().strip()
                : captureUrlsById.get(cap.captureId().toLowerCase(Locale.ROOT));
        if (url != null) {
          urlsById.putIfAbsent(entry.handle().strip().toLowerCase(Locale.ROOT), url);
        }
      }
    }
  }

  private static String replaceMaterialLinksInLine(String line, Map<String, String> urlsById) {
    if (!StringUtils.containsIgnoreCase(line, MATERIAL_SCHEME)) {
      return line;
    }
    StringBuilder result = new StringBuilder(line.length());
    int i = 0;
    int len = line.length();
    while (i < len) {
      if (line.charAt(i) == '`') {
        int ticks = 0;
        while (i + ticks < len && line.charAt(i + ticks) == '`') {
          ticks++;
        }
        String delim = line.substring(i, i + ticks);
        int close = findClosingBacktickRun(line, i + ticks, ticks);
        if (close >= 0) {
          result.append(line, i, close + ticks);
          i = close + ticks;
          continue;
        }
        result.append(delim);
        i += ticks;
        continue;
      }
      int nextTick = line.indexOf('`', i);
      int segEnd = nextTick < 0 ? len : nextTick;
      String chunk = line.substring(i, segEnd);
      Matcher m = MATERIAL_LINK.matcher(chunk);
      StringBuffer sb = new StringBuffer();
      while (m.find()) {
        String id = m.group(2).toLowerCase(Locale.ROOT);
        String url = urlsById.get(id);
        if (url != null) {
          m.appendReplacement(sb, Matcher.quoteReplacement("[" + m.group(1) + "](" + url + ")"));
        } else {
          m.appendReplacement(sb, Matcher.quoteReplacement(m.group(0)));
        }
      }
      m.appendTail(sb);
      result.append(sb);
      i = segEnd;
    }
    return result.toString();
  }

  private static int findClosingBacktickRun(String line, int from, int ticks) {
    int len = line.length();
    int pos = from;
    while (pos < len) {
      int tickStart = line.indexOf('`', pos);
      if (tickStart < 0) {
        return -1;
      }
      int runLen = 0;
      while (tickStart + runLen < len && line.charAt(tickStart + runLen) == '`') {
        runLen++;
      }
      if (runLen == ticks) {
        return tickStart;
      }
      pos = tickStart + runLen;
    }
    return -1;
  }

  private static String extractMaterialUrl(MaterialView view) {
    if (view == null) {
      return null;
    }
    if (StringUtils.isNotBlank(view.sourceUrl())) {
      return view.sourceUrl().strip();
    }
    if (view.card() != null && view.card().url() != null && !view.card().url().isBlank()) {
      return view.card().url().strip();
    }
    String ext = view.externalSource();
    if (ext == null || ext.isBlank()) {
      return null;
    }
    int http = ext.indexOf("https://");
    if (http < 0) {
      http = ext.indexOf("http://");
    }
    return http >= 0 ? ext.substring(http).strip() : null;
  }

  private List<EditorNode> compileSegments(
      RunLease lease,
      String operationId,
      String markdown,
      SandboxFiles sandbox,
      Set<String> warnings) {
    String[] lines = markdown.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
    List<EditorNode> nodes = new ArrayList<>();
    StringBuilder buffer = new StringBuilder();
    int specialIndex = 0;

    int i = 0;
    while (i < lines.length) {
      String line = lines[i];
      String trimmed = line.strip();

      Matcher fenceOpen = FENCE_OPEN.matcher(line);
      if (fenceOpen.matches()) {
        String fenceDelim = fenceOpen.group(1);
        String lang = fenceOpen.group(2).strip().toLowerCase(Locale.ROOT);
        int close = findFenceClose(lines, i + 1, fenceDelim);
        int bodyEnd = close < 0 ? lines.length : close;
        String fenceBody = StringUtils.join(lines, '\n', i + 1, bodyEnd);
        if (LANG_DRAWIO.equals(lang) || "html".equals(lang)) {
          flushMarkdownSegment(buffer, nodes);
          if (LANG_DRAWIO.equals(lang)) {
            nodes.add(
                mediaResolver.compileInlineDrawio(
                    lease, operationId, specialIndex++, fenceBody, sandbox));
          } else {
            nodes.add(
                mediaResolver.compileInlineHtml(
                    lease, operationId, specialIndex++, fenceBody, sandbox, warnings));
          }
          i = close < 0 ? lines.length : close + 1;
          continue;
        }
        for (int k = i; k <= (close < 0 ? lines.length - 1 : close); k++) {
          appendLine(buffer, lines[k]);
        }
        i = close < 0 ? lines.length : close + 1;
        continue;
      }

      Matcher diagramMarker = DIAGRAM_MARKER.matcher(trimmed);
      if (diagramMarker.matches()) {
        flushMarkdownSegment(buffer, nodes);
        nodes.add(
            mediaResolver.buildDiagramMarkerNode(
                lease.ownerId(),
                operationId,
                specialIndex++,
                diagramMarker.group(1),
                diagramMarker.group(2),
                diagramMarker.group(3)));
        i++;
        continue;
      }

      Matcher htmlMarker = HTML_MARKER.matcher(trimmed);
      if (htmlMarker.matches()) {
        flushMarkdownSegment(buffer, nodes);
        boolean external = "true".equals(htmlMarker.group(3));
        nodes.add(
            mediaResolver.buildHtmlMarkerNode(
                lease.ownerId(),
                operationId,
                specialIndex++,
                htmlMarker.group(1),
                htmlMarker.group(2),
                external));
        i++;
        continue;
      }

      Matcher imgMarker = WORKSPACE_IMAGE_MARKER.matcher(trimmed);
      if (imgMarker.matches()) {
        flushMarkdownSegment(buffer, nodes);
        nodes.add(
            mediaResolver.resolveWorkspaceImageNode(
                lease,
                operationId,
                specialIndex++,
                imgMarker.group(1),
                imgMarker.group(2),
                sandbox));
        i++;
        continue;
      }

      appendLine(buffer, line);
      i++;
    }
    flushMarkdownSegment(buffer, nodes);
    return List.copyOf(nodes);
  }

  private void flushMarkdownSegment(StringBuilder buffer, List<EditorNode> out) {
    if (buffer.isEmpty()) {
      return;
    }
    String segment = buffer.toString();
    buffer.setLength(0);
    if (segment.isBlank()) {
      return;
    }
    KnowledgeApi.MarkdownConversion converted = knowledge.parseMarkdown(segment, List.of());
    if (converted != null && converted.content() != null && converted.content().editor() != null) {
      out.addAll(converted.content().editor().children());
    }
  }

  private static int findFenceClose(String[] lines, int start, String delim) {
    for (int i = start; i < lines.length; i++) {
      if (isFenceClose(lines[i], delim)) {
        return i;
      }
    }
    return -1;
  }

  private static boolean isFenceClose(String line, String openDelim) {
    String trimmed = line.strip();
    char fenceChar = openDelim.charAt(0);
    if (trimmed.length() < openDelim.length()) {
      return false;
    }
    for (int i = 0; i < trimmed.length(); i++) {
      if (trimmed.charAt(i) != fenceChar) {
        return false;
      }
    }
    return true;
  }

  private static void appendLine(StringBuilder sb, String line) {
    if (!sb.isEmpty()) {
      sb.append('\n');
    }
    sb.append(line);
  }
}
