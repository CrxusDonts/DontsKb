package com.donts.backend.knowledge.application.importexport.planning;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.MarkdownConversion;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.importexport.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.PlannedAsset;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.PlannedDocument;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.Warning;
import java.net.URI;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.commonmark.Extension;
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension;
import org.commonmark.ext.gfm.tables.TablesExtension;
import org.commonmark.ext.task.list.items.TaskListItemsExtension;
import org.commonmark.node.Heading;
import org.commonmark.node.Image;
import org.commonmark.node.Link;
import org.commonmark.node.Node;
import org.commonmark.node.Text;
import org.commonmark.parser.Parser;
import org.commonmark.renderer.markdown.MarkdownRenderer;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;

/**
 * 普通目录、Markdown和HTML的页面规划；资源只在引用时选入。
 */
@RequiredArgsConstructor
final class FileImportPlanner {
  /**
   * Markdown正文转换使用已公开的知识模块边界。
   */
  private final KnowledgeApi knowledge;

  /**
   * 官方扩展与知识转换一致。
   */
  private static final List<Extension> EXTENSIONS =
      List.of(
          TablesExtension.create(),
          StrikethroughExtension.create(),
          TaskListItemsExtension.create());

  /**
   * 显式解析预算避免病态Markdown耗尽栈。
   */
  private static final Parser PARSER =
      Parser.builder()
          .extensions(EXTENSIONS)
          .maxOpenBlockParsers(100)
          .maxInlineNesting(100)
          .build();

  /**
   * 资源和页面URL替换后仍由真实语法渲染器转义。
   */
  private static final MarkdownRenderer RENDERER =
      MarkdownRenderer.builder().extensions(EXTENSIONS).build();

  ImportPlan plan(String hash, Map<String, byte[]> entries, List<Warning> warnings) {
    PageLayout layout = allocatePages(entries);
    Map<String, PlannedAsset> selected = new LinkedHashMap<>();
    List<PlannedDocument> documents = new ArrayList<>();
    Map<String, Integer> positions = new HashMap<>();
    for (String path : layout.ids().keySet()) {
      String parent = parent(path);
      PlannedContent page =
          planPage(
              path, layout.folders().contains(path), entries, layout.ids(), selected, warnings);
      int position = positions.getOrDefault(parent, 0);
      positions.put(parent, position + 1);
      documents.add(
          new PlannedDocument(
              layout.ids().get(path),
              path,
              page.title(),
              parent == null ? null : layout.ids().get(parent),
              position,
              List.of(),
              page.content()));
    }
    if (selected.size() > 100) {
      throw ExchangeLimits.tooLarge();
    }
    for (String path : entries.keySet()) {
      if (!isPage(path) && !selected.containsKey(path)) {
        warnings.add(new Warning(path, "unused_asset", "未被正文引用的文件不会上传"));
      }
    }
    return new ImportPlan(hash, documents, new ArrayList<>(selected.values()), warnings);
  }

  private static PageLayout allocatePages(Map<String, byte[]> entries) {
    // 所有页面先分配标识，目录页面和正文内相对链接使用同一份索引。
    Map<String, String> ids = new LinkedHashMap<>();
    Set<String> folders = new LinkedHashSet<>();
    for (String path : entries.keySet()) {
      if (isPage(path)) {
        String parent = parent(path);
        while (parent != null) {
          folders.add(parent);
          parent = parent(parent);
        }
      }
    }
    List<String> paths = new ArrayList<>(folders);
    for (String path : entries.keySet()) {
      if (isPage(path)) {
        paths.add(path);
      }
    }
    paths.sort(String::compareTo);
    if (paths.isEmpty() || paths.size() > 100) {
      throw ExchangeLimits.tooLarge();
    }
    for (String path : paths) {
      if (ids.putIfAbsent(path, UUID.randomUUID().toString()) != null) {
        throw ExchangeLimits.invalid();
      }
    }
    return new PageLayout(ids, folders);
  }

  private PlannedContent planPage(
      String path,
      boolean folder,
      Map<String, byte[]> entries,
      Map<String, String> ids,
      Map<String, PlannedAsset> selected,
      List<Warning> warnings) {
    String title = title(path);
    if (folder) {
      return new PlannedContent(title, empty());
    }
    if (isHtml(path)) {
      return htmlPage(path, title, entries, selected, warnings);
    }
    return markdownPage(path, title, entries, ids, selected, warnings);
  }

  private static PlannedContent htmlPage(
      String path,
      String title,
      Map<String, byte[]> entries,
      Map<String, PlannedAsset> selected,
      List<Warning> warnings) {
    byte[] html = entries.get(path);
    if (html.length > 5 * 1024 * 1024) {
      throw ExchangeLimits.tooLarge();
    }
    String input = ExchangeLimits.utf8(html);
    Document parsed = Jsoup.parse(input, "", org.jsoup.parser.Parser.htmlParser().setMaxDepth(100));
    if (!parsed.title().isBlank()) {
      title = ImportPlanner.boundedTitle(parsed.title());
    }
    PlannedAsset asset = select(path, entries, selected, "text/html");
    Map<String, Object> attrs = assetAttributes(asset);
    attrs.put(TiptapAttributes.TITLE, title.isBlank() ? "HTML" : title);
    attrs.put(TiptapAttributes.CAPTION, null);
    attrs.put(TiptapAttributes.HEIGHT, 560);
    attrs.put(TiptapAttributes.EXTERNAL_RESOURCES, false);
    DocumentContent content =
        new DocumentContent(
            4,
            TiptapNodes.node(
                "doc",
                null,
                null,
                List.of(TiptapNodes.node("htmlEmbed", attrs, null, null, null)),
                null));
    if (!parsed.select("[src],[href],style,script,iframe").isEmpty()) {
      warnings.add(
          new Warning(path, "html_external_resources_disabled", "HTML原始文件已保留，外部资源默认关闭且预览不执行源码"));
    }
    return new PlannedContent(title, content);
  }

  private PlannedContent markdownPage(
      String path,
      String title,
      Map<String, byte[]> entries,
      Map<String, String> ids,
      Map<String, PlannedAsset> selected,
      List<Warning> warnings) {
    String markdown = ExchangeLimits.utf8(entries.get(path));
    Node ast = PARSER.parse(markdown);
    String heading = firstHeading(ast);
    if (heading != null && !heading.isBlank()) {
      title = ImportPlanner.boundedTitle(heading);
    }
    rewriteLinks(ast, path, entries, ids, selected, warnings);
    List<AssetView> metadata = selected.values().stream().map(ImportPlanner::metadata).toList();
    MarkdownConversion converted = knowledge.parseMarkdown(RENDERER.render(ast), metadata);
    DocumentContent content = converted.content();
    for (KnowledgeApi.ConversionWarning warning : converted.warnings()) {
      warnings.add(new Warning(path, warning.code(), warning.desc()));
    }
    return new PlannedContent(title, content);
  }

  private static void rewriteLinks(
      Node ast,
      String path,
      Map<String, byte[]> entries,
      Map<String, String> ids,
      Map<String, PlannedAsset> assets,
      List<Warning> warnings) {
    ArrayDeque<Node> pending = new ArrayDeque<>();
    pending.add(ast);
    int count = 0;
    while (!pending.isEmpty()) {
      Node node = pending.removeFirst();
      if (++count > 50000) {
        throw ExchangeLimits.tooLarge();
      }
      for (Node child = node.getFirstChild(); child != null; child = child.getNext()) {
        pending.addLast(child);
      }
      String destination = null;
      if (node instanceof Link link) {
        destination = link.getDestination();
      } else if (node instanceof Image image) {
        destination = image.getDestination();
      }
      if (destination == null || destination.isEmpty()) {
        continue;
      }
      String rewritten = rewriteDestination(destination, path, entries, ids, assets, warnings);
      if (rewritten == null) {
        continue;
      }
      if (node instanceof Link link) {
        link.setDestination(rewritten);
      } else if (node instanceof Image image) {
        image.setDestination(rewritten);
      }
    }
  }

  private static String rewriteDestination(
      String destination,
      String path,
      Map<String, byte[]> entries,
      Map<String, String> ids,
      Map<String, PlannedAsset> assets,
      List<Warning> warnings) {
    URI uri;
    try {
      uri = URI.create(destination);
    } catch (IllegalArgumentException failure) {
      throw ExchangeLimits.invalid();
    }
    if (uri.isAbsolute() || destination.startsWith("//") || destination.startsWith("/")) {
      if (destination.startsWith("asset:")) {
        throw ExchangeLimits.invalid();
      }
      return null;
    }
    String local = uri.getPath();
    if (local == null || local.isEmpty()) {
      if (uri.getFragment() != null) {
        warnings.add(new Warning(path, "fragment_not_preserved", "Markdown页内块定位不作为原生块地址保留"));
      }
      return null;
    }
    Path resolved = Path.of(path).getParent();
    resolved = (resolved == null ? Path.of(local) : resolved.resolve(local)).normalize();
    String target = ExchangeLimits.path(resolved.toString());
    String rewritten;
    if (ids.containsKey(target)) {
      rewritten = "/documents/" + ids.get(target);
      if (uri.getFragment() != null) {
        warnings.add(new Warning(path, "fragment_not_preserved", "Markdown页内块定位不作为原生块地址保留"));
      }
    } else {
      PlannedAsset asset = select(target, entries, assets, null);
      rewritten = "asset:" + asset.id();
    }
    return rewritten;
  }

  private static PlannedAsset select(
      String path, Map<String, byte[]> entries, Map<String, PlannedAsset> selected, String mime) {
    PlannedAsset current = selected.get(path);
    if (current != null) {
      return current;
    }
    byte[] bytes = entries.get(path);
    if (bytes == null) {
      throw ExchangeLimits.invalid();
    }
    if (selected.size() >= 100 || bytes.length > ExchangeLimits.INPUT_BYTES) {
      throw ExchangeLimits.tooLarge();
    }
    String filename = path.substring(path.lastIndexOf('/') + 1);
    ImportPlanner.validateMetadata(filename, mime == null ? ImportPlanner.mime(path) : mime);
    PlannedAsset created =
        new PlannedAsset(
            UUID.randomUUID().toString(),
            path,
            filename,
            mime == null ? ImportPlanner.mime(path) : mime,
            bytes);
    selected.put(path, created);
    return created;
  }

  private static Map<String, Object> assetAttributes(PlannedAsset asset) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put(TiptapAttributes.BLOCK_ID, UUID.randomUUID().toString());
    attrs.put(TiptapAttributes.ASSET_ID, asset.id());
    attrs.put(TiptapAttributes.FILENAME, asset.filename());
    attrs.put(TiptapAttributes.MIME_TYPE, asset.mimeType());
    attrs.put(TiptapAttributes.SIZE, asset.bytes().length);
    return attrs;
  }

  private static String firstHeading(Node ast) {
    for (Node node = ast.getFirstChild(); node != null; node = node.getNext()) {
      if (node instanceof Heading) {
        StringBuilder text = new StringBuilder();
        ArrayDeque<Node> queue = new ArrayDeque<>();
        queue.add(node);
        while (!queue.isEmpty()) {
          Node current = queue.removeFirst();
          if (current instanceof Text value) {
            text.append(value.getLiteral());
          }
          for (Node child = current.getFirstChild(); child != null; child = child.getNext()) {
            queue.addLast(child);
          }
        }
        return text.toString();
      }
    }
    return null;
  }

  private static String parent(String path) {
    int slash = path.lastIndexOf('/');
    return slash < 0 ? null : path.substring(0, slash);
  }

  private static String title(String path) {
    String name = path.substring(path.lastIndexOf('/') + 1);
    int dot = name.lastIndexOf('.');
    return ImportPlanner.boundedTitle(dot > 0 ? name.substring(0, dot) : name);
  }

  private static boolean isPage(String path) {
    return path.toLowerCase(Locale.ROOT).endsWith(".md") || isHtml(path);
  }

  private static boolean isHtml(String path) {
    String lower = path.toLowerCase(Locale.ROOT);
    return lower.endsWith(".html") || lower.endsWith(".htm");
  }

  private static DocumentContent empty() {
    return new DocumentContent(
        4,
        TiptapNodes.node(
            "doc",
            null,
            null,
            List.of(
                TiptapNodes.node(
                    "paragraph",
                    Map.of(TiptapAttributes.BLOCK_ID, UUID.randomUUID().toString()),
                    null,
                    null,
                    null)),
            null));
  }

  /**
   * 页面索引及需要生成空白正文的目录集合。
   *
   * @param ids 路径到预分配页面标识的有序索引
   * @param folders 需要生成目录页面的相对路径集合
   */
  private record PageLayout(Map<String, String> ids, Set<String> folders) {}

  /**
   * 单个文件的已确定标题和正文，尚不含树位置。
   *
   * @param title 已检查的页面标题
   * @param content 已转换且通过预算校验的正文
   */
  private record PlannedContent(String title, DocumentContent content) {}
}
