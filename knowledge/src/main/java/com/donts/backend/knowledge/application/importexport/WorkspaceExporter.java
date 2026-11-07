package com.donts.backend.knowledge.application.importexport;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.ExportDocument;
import com.donts.backend.knowledge.api.KnowledgeApi.MarkdownText;
import com.donts.backend.knowledge.application.importexport.planning.ImportPlanner;
import com.donts.backend.knowledge.domain.content.model.ContentAssetReference;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.importexport.model.ArchiveManifest;
import com.donts.backend.knowledge.domain.importexport.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.Warning;
import com.donts.backend.knowledge.infrastructure.importexport.archive.ZipArchives;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.commonmark.Extension;
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension;
import org.commonmark.ext.gfm.tables.TablesExtension;
import org.commonmark.ext.task.list.items.TaskListItemsExtension;
import org.commonmark.node.BulletList;
import org.commonmark.node.Document;
import org.commonmark.node.Image;
import org.commonmark.node.Link;
import org.commonmark.node.ListItem;
import org.commonmark.node.Node;
import org.commonmark.node.Paragraph;
import org.commonmark.node.Text;
import org.commonmark.parser.Parser;
import org.commonmark.renderer.markdown.MarkdownRenderer;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "backend.asset.enabled", havingValue = "true")
@RequiredArgsConstructor
public class WorkspaceExporter {
  /**
   * 一致快照与转换的知识公开边界。
   */
  private final KnowledgeApi knowledge;

  /**
   * 按实际账号读取不可变资源，不接受对象键或远程地址。
   */
  private final AssetApi assets;

  /**
   * 读取和输出可读Markdown的官方扩展。
   */
  private static final List<Extension> EXTENSIONS =
      List.of(
          TablesExtension.create(),
          StrikethroughExtension.create(),
          TaskListItemsExtension.create());

  public byte[] export(String owner, List<String> ids, boolean descendants) {
    List<ExportDocument> documents = knowledge.readExportSnapshot(owner, ids, descendants);
    if (documents.isEmpty() || documents.size() > 100) {
      throw ExchangeLimits.tooLarge();
    }
    // 1. 根据服务器快照汇总唯一资源，一次检查全部归属后读取不可变字节。
    Set<String> resourceIds = new LinkedHashSet<>();
    Map<String, String> pagePaths = new LinkedHashMap<>();
    for (ExportDocument selected : documents) {
      pagePaths.put(selected.document().id(), "documents/" + selected.document().id() + ".md");
      for (ContentAssetReference reference : selected.document().content().assetReferences()) {
        resourceIds.add(reference.assetId());
      }
      resourceIds.addAll(selected.attachmentIds());
    }
    if (resourceIds.size() > 100) {
      throw ExchangeLimits.tooLarge();
    }
    List<AssetView> metadata =
        resourceIds.isEmpty() ? List.of() : assets.listOwned(owner, new ArrayList<>(resourceIds));
    Map<String, AssetView> byId = new HashMap<>();
    for (AssetView value : metadata) {
      byId.put(value.id(), value);
    }
    if (!byId.keySet().equals(resourceIds)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    Map<String, byte[]> entries = new LinkedHashMap<>();
    Map<String, String> resourcePaths = new HashMap<>();
    List<ArchiveManifest.Resource> resources = new ArrayList<>();
    long total = 0;
    for (String id : resourceIds) {
      AssetView value = byId.get(id);
      if (value.size() > ExchangeLimits.INPUT_BYTES - total) {
        throw ExchangeLimits.tooLarge();
      }
      AssetDownload downloaded = assets.read(owner, id);
      byte[] bytes = downloaded.bytes();
      if (bytes.length != value.size() || !ImportPlanner.sha256(bytes).equals(value.sha256())) {
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      total += bytes.length;
      String path = ExchangeLimits.path("assets/" + id + "/" + value.fileName());
      entries.put(path, bytes);
      resourcePaths.put(id, path);
      resources.add(
          new ArchiveManifest.Resource(
              id, value.fileName(), value.contentType(), path, value.size(), value.sha256()));
    }
    // 2. 权威原生JSON保留全部图表/HTML/样式；Markdown投影附可检查损失告警。
    List<ArchiveManifest.Page> pages = new ArrayList<>();
    Map<String, Integer> positions = new HashMap<>();
    List<Warning> warnings = new ArrayList<>();
    for (ExportDocument selected : documents) {
      DocumentContent content = selected.document().content();
      MarkdownText rendered = knowledge.renderMarkdown(content);
      String markdown =
          portable(
              rendered.markdown(),
              pagePaths,
              resourcePaths,
              warnings,
              pagePaths.get(selected.document().id()));
      byte[] bytes = markdown.getBytes(StandardCharsets.UTF_8);
      if (bytes.length > ExchangeLimits.TEXT_BYTES) {
        throw ExchangeLimits.tooLarge();
      }
      total += bytes.length;
      if (total > ExchangeLimits.INPUT_BYTES) {
        throw ExchangeLimits.tooLarge();
      }
      entries.put(pagePaths.get(selected.document().id()), bytes);
      String parent = selected.parentId();
      int position = positions.getOrDefault(parent, 0);
      positions.put(parent, position + 1);
      pages.add(
          new ArchiveManifest.Page(
              selected.document().id(),
              selected.document().title(),
              parent,
              position,
              selected.document().tags().stream().map(KnowledgeApi.TagReference::name).toList(),
              pagePaths.get(selected.document().id()),
              content,
              selected.attachmentIds()));
      for (KnowledgeApi.ConversionWarning warning : rendered.warnings()) {
        warnings.add(
            new Warning(pagePaths.get(selected.document().id()), warning.code(), warning.desc()));
      }
    }
    entries.put(
        "manifest.json",
        JsonUtils.toJson(new ArchiveManifest(2, pages, resources))
            .getBytes(StandardCharsets.UTF_8));
    entries.put("warnings.json", JsonUtils.toJson(warnings).getBytes(StandardCharsets.UTF_8));
    Document readme = new Document();
    Paragraph introduction = new Paragraph();
    introduction.appendChild(
        new Text(
            "DontsKb离线导出。manifest.json保存完整权威正文，documents提供可读Markdown。仅包含所选服务器快照与引用附件，不包含历史、本地草稿或凭据。"));
    readme.appendChild(introduction);
    BulletList list = new BulletList();
    readme.appendChild(list);
    for (ArchiveManifest.Page page : pages) {
      ListItem item = new ListItem();
      Paragraph paragraph = new Paragraph();
      Link link = new Link(page.path(), null);
      link.appendChild(new Text(page.title().isBlank() ? "未命名" : page.title()));
      paragraph.appendChild(link);
      item.appendChild(paragraph);
      list.appendChild(item);
    }
    entries.put(
        "README.md",
        MarkdownRenderer.builder().build().render(readme).getBytes(StandardCharsets.UTF_8));
    return ZipArchives.write(entries);
  }

  private String portable(
      String markdown,
      Map<String, String> pages,
      Map<String, String> resources,
      List<Warning> warnings,
      String path) {
    Parser parser =
        Parser.builder()
            .extensions(EXTENSIONS)
            .maxInlineNesting(100)
            .maxOpenBlockParsers(100)
            .build();
    Node ast = parser.parse(markdown);
    ArrayDeque<Node> pending = new ArrayDeque<>();
    pending.add(ast);
    while (!pending.isEmpty()) {
      Node node = pending.removeFirst();
      for (Node child = node.getFirstChild(); child != null; child = child.getNext()) {
        pending.addLast(child);
      }
      String destination =
          node instanceof Link link
              ? link.getDestination()
              : node instanceof Image image ? image.getDestination() : null;
      if (destination == null) {
        continue;
      }
      String changed = destination;
      if (destination.startsWith("asset:")) {
        String id = destination.substring(6);
        String resource = resources.get(id);
        if (resource == null) {
          throw new BusinessException(ErrorCode.INTERNAL_ERROR);
        }
        changed = "../" + resource;
      } else if (destination.startsWith("/documents/")) {
        URI target = URI.create(destination);
        String id = target.getPath().substring(11);
        String selected = pages.get(id);
        if (selected != null) {
          changed = "./" + selected.substring("documents/".length());
          if (target.getRawQuery() != null || target.getFragment() != null) {
            warnings.add(new Warning(path, "fragment_not_preserved", "Markdown页内块定位不作为原生块地址保留"));
          }
        } else {
          warnings.add(new Warning(path, "unselected_document_link", "内部链接目标不在导出选择中，未自动扩大导出范围"));
        }
      }
      if (!changed.equals(destination)) {
        try {
          changed = new URI(null, null, changed, null).toASCIIString();
        } catch (URISyntaxException failure) {
          throw ExchangeLimits.invalid();
        }
        if (node instanceof Link link) {
          link.setDestination(changed);
        } else if (node instanceof Image image) {
          image.setDestination(changed);
        }
      }
    }
    return MarkdownRenderer.builder().extensions(EXTENSIONS).build().render(ast);
  }
}
