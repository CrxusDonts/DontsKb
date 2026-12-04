package com.donts.backend.blog.application.render;

import com.donts.backend.blog.domain.model.ContentProjection;
import com.donts.backend.blog.domain.model.Heading;
import com.donts.backend.blog.domain.model.MediaBinding;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.ProjectionWarning;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.Transformer;
import javax.xml.transform.TransformerException;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.springframework.stereotype.Component;
import org.w3c.dom.Document;
import org.w3c.dom.Element;

/**
 * 用 JDK DOM 构造公开正文；已隔离的 HTML 作品只写入沙箱框架的属性。
 */
@Component
public class BlogRenderer {
  public static Document document() throws ParserConfigurationException {
    DocumentBuilderFactory factory = DocumentBuilderFactory.newDefaultInstance();
    factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
    return factory.newDocumentBuilder().newDocument();
  }

  public static String serialize(Document document, boolean html) throws TransformerException {
    TransformerFactory factory = TransformerFactory.newDefaultInstance();
    factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
    Transformer transformer = factory.newTransformer();
    transformer.setOutputProperty(OutputKeys.METHOD, html ? "html" : "xml");
    transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, html ? "yes" : "no");
    transformer.setOutputProperty(OutputKeys.ENCODING, "UTF-8");
    StringWriter output = new StringWriter();
    transformer.transform(new DOMSource(document), new StreamResult(output));
    return output.toString();
  }

  public ContentProjection render(
      DocumentContent content,
      String mediaPrefix,
      List<MediaBinding> resources,
      List<PostRecord> targets,
      String siteKey,
      Map<String, BlogHtmlEmbed> inlineHtml) {
    try {
      Document document = document();
      Element root = document.createElement("article");
      document.appendChild(root);
      Map<String, MediaBinding> media = new LinkedHashMap<>();
      for (MediaBinding binding : resources) {
        media.put(binding.assetId(), binding);
      }
      Map<String, String> links = new LinkedHashMap<>();
      for (PostRecord target : targets) {
        links.put(
            target.sourceDocumentId(),
            PublishingRules.PUBLIC_BLOG_PATH_PREFIX + siteKey + "/" + target.fixedSlug());
      }
      RenderContext context =
          new RenderContext(
              document,
              mediaPrefix,
              media,
              links,
              inlineHtml,
              new ArrayList<>(),
              new LinkedHashSet<>());
      BlogBlockRenderer.renderNode(content.editor(), root, context);
      String html = serialize(document, true);
      if (!inlineHtml.isEmpty()
          && html.getBytes(StandardCharsets.UTF_8).length
              > PublishingRules.MAX_EMBEDDED_PROJECTION_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      List<String> warningCodes =
          context.warnings().stream().map(ProjectionWarning::getCode).toList();
      return new ContentProjection(html, content.plainText(), context.headings(), warningCodes);
    } catch (BusinessException failure) {
      throw failure;
    } catch (ParserConfigurationException | TransformerException | RuntimeException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }

  public List<String> internalTargets(DocumentContent content) {
    Set<String> ids = new LinkedHashSet<>();
    List<EditorNode> pending = new ArrayList<>();
    pending.add(content.editor());
    for (int index = 0; index < pending.size(); index++) {
      EditorNode node = pending.get(index);
      pending.addAll(node.children());
      if (node instanceof InternalLinkNode link) {
        ids.add(link.attributes().targetDocumentId().value());
      }
      for (EditorMark mark : node.styles()) {
        if (EditorMarkType.findByCode(mark.type()).orElse(null) == EditorMarkType.LINK) {
          String target =
              BlogBlockRenderer.documentTarget((String) mark.attrs().get(TiptapAttributes.HREF));
          if (target != null) {
            ids.add(target);
          }
        }
      }
    }
    return List.copyOf(ids);
  }

  /**
   * 单次DOM构造的局部状态，不共享可变的解析器或文档。
   *
   * @param document 输出文档
   * @param prefix   已验证资源路由前缀
   * @param media    显式资源清单
   * @param links    已公开来源的映射
   * @param inlineHtml 已隔离的 HTML 文档，键为当前正文资源 ID
   * @param headings 目录
   * @param warnings 转换警告编码
   */
  record RenderContext(
      Document document,
      String prefix,
      Map<String, MediaBinding> media,
      Map<String, String> links,
      Map<String, BlogHtmlEmbed> inlineHtml,
      List<Heading> headings,
      Set<ProjectionWarning> warnings) {}
}
