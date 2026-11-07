package com.donts.backend.knowledge.domain.reference.service;

import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.reference.model.ContentBlock;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 搜索定位与引用关系共享同一权威树投影，不解析序列化JSON或访问目标页面。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class ContentProjection {
  /**
   * 文字可直接归属、不会重复包含子块正文的原生节点。
   */
  private static final Set<EditorNodeType> TEXT_BLOCKS =
      Set.of(
          EditorNodeType.PARAGRAPH,
          EditorNodeType.HEADING,
          EditorNodeType.DETAILS_SUMMARY,
          EditorNodeType.CODE_BLOCK,
          EditorNodeType.ASSET_IMAGE,
          EditorNodeType.ATTACHMENT,
          EditorNodeType.HTML_EMBED,
          EditorNodeType.DIAGRAM);

  public static List<ContentBlock> blocks(DocumentContent content) {
    List<ContentBlock> result = new ArrayList<>();
    ArrayDeque<EditorNode> pending = new ArrayDeque<>();
    pending.push(content.editor());
    while (!pending.isEmpty()) {
      EditorNode node = pending.pop();
      if (TEXT_BLOCKS.contains(node.type())) {
        result.add(new ContentBlock(node.blockId(), EditorContent.plainText(node)));
      }
      for (int index = node.children().size() - 1; index >= 0; index--) {
        pending.push(node.children().get(index));
      }
    }
    return List.copyOf(result);
  }

  public static List<DocumentLink> links(DocumentContent content) {
    Map<String, String> excerpts = new LinkedHashMap<>();
    for (ContentBlock block : blocks(content)) {
      excerpts.put(block.blockId(), excerpt(block.text()));
    }
    Set<DocumentLink> found = new LinkedHashSet<>();
    ArrayDeque<EditorFrame> pending = new ArrayDeque<>();
    pending.push(new EditorFrame(content.editor(), null));
    while (!pending.isEmpty()) {
      EditorFrame frame = pending.pop();
      EditorNode node = frame.node();
      String block = TEXT_BLOCKS.contains(node.type()) ? node.blockId() : frame.blockId();
      if (node instanceof InternalLinkNode link && block != null) {
        found.add(
            new DocumentLink(
                block,
                UUID.fromString(link.attributes().targetDocumentId().value()).toString(),
                link.attributes().targetBlockId().value(),
                excerpts.get(block)));
      }
      for (EditorMark mark : node.styles()) {
        if (mark.type().equals("link")) {
          addHref(found, block, (String) mark.attrs().get("href"), excerpts);
        }
      }
      for (int index = node.children().size() - 1; index >= 0; index--) {
        pending.push(new EditorFrame(node.children().get(index), block));
      }
    }
    return List.copyOf(found);
  }

  public static String excerpt(String text) {
    String normalized = text.strip();
    int size = normalized.codePointCount(0, normalized.length());
    return size <= 180
        ? normalized
        : normalized.substring(0, normalized.offsetByCodePoints(0, 180));
  }

  private static void addHref(
      Set<DocumentLink> links, String block, String href, Map<String, String> excerpts) {
    if (block == null || href == null || !href.startsWith("/documents/")) {
      return;
    }
    try {
      URI uri = URI.create(href);
      String path = uri.getPath();
      if (!path.matches("/documents/[0-9a-fA-F-]{36}")) {
        return;
      }
      String target = UUID.fromString(path.substring("/documents/".length())).toString();
      String targetBlock = null;
      if (uri.getRawQuery() != null) {
        if (!uri.getRawQuery().startsWith("block=") || uri.getRawQuery().contains("&")) {
          return;
        }
        targetBlock = URLDecoder.decode(uri.getRawQuery().substring(6), StandardCharsets.UTF_8);
        if (!targetBlock.matches("[A-Za-z0-9_-]{1,64}")) {
          return;
        }
      }
      links.add(new DocumentLink(block, target, targetBlock, excerpts.getOrDefault(block, "")));
    } catch (IllegalArgumentException malformed) {
      // 无法定位的链接保持原文；关系投影不将外部URL或畸形目标伪装成内部页面。
    }
  }

  /**
   * 原生节点及所在实际文字块。
   *
   * @param node 当前节点
   * @param blockId 最近的文字块标识
   */
  private record EditorFrame(EditorNode node, String blockId) {}
}
