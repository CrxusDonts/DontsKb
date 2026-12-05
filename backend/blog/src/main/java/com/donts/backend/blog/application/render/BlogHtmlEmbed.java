package com.donts.backend.blog.application.render;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedAttributes;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import lombok.experimental.Accessors;
import org.apache.commons.lang3.StringUtils;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.w3c.dom.Element;

/**
 * HTML 作品保留作者的 SVG、CSS 和脚本。
 *
 * <p>严格白名单内的纯静态、无脚本、无外部资源的 HTML/SVG 作品在发布期直接以声明式 Shadow DOM
 * 内联输出；其余交互脚本或受限作品继续隔离在无网络权限的 sandbox iframe 中运行。
 */
@RequiredArgsConstructor(access = AccessLevel.PRIVATE)
public final class BlogHtmlEmbed {
  private static final String POLICY =
      "default-src 'none'; base-uri 'none'; connect-src 'none'; form-action 'none';"
          + " frame-src 'none'; object-src 'none'; worker-src 'none';"
          + " script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:;"
          + " img-src data: blob:; media-src data: blob:; font-src data: blob:";
  private static final String HTML_STYLE = "style";
  private static final String NO_REFERRER = "no-referrer";

  private static final Pattern CSS_URL =
      Pattern.compile(
          "/\\*.*?(?:\\*/|\\z)|(?:url\\(\\s*|@import\\s+(?=[\"']))(?:\"([^\"]*)\"|'([^']*)'|([^\\s)\"';]+))|\"[^\"]*\"|'[^']*'",
          Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
  private static final Pattern SRCSET_URL = Pattern.compile("(?:^|,\\s*)([^\\s]+)(?:\\s+[^,]*)?");
  private final String srcdoc;

  @Getter
  @Accessors(fluent = true)
  private final boolean requiresNetwork;

  private final BlogStaticHtmlInline.Spec staticInline;

  public static BlogHtmlEmbed fromBytes(byte[] bytes) {
    String source;
    try {
      source = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
    } catch (CharacterCodingException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    source = StringUtils.removeStart(source, "\uFEFF");
    if (source.isBlank() || source.indexOf(0) >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    var document = Jsoup.parse(source);
    document.outputSettings().prettyPrint(false);
    BlogStaticHtmlInline.Spec inline = BlogStaticHtmlInline.tryBuild(document, bytes.length);
    document.select("link:not([rel~=^(?i:stylesheet|alternate stylesheet|icon)$])").remove();
    document
        .select("base, meta[http-equiv=refresh], meta[name=referrer], frame, iframe, object, embed")
        .remove();
    boolean requiresNetwork = requiresNetwork(document);
    if (requiresNetwork) {
      inline = null;
    }
    document.head().prependElement("meta").attr("name", "referrer").attr("content", NO_REFERRER);
    document
        .head()
        .prependElement("meta")
        .attr("http-equiv", "Content-Security-Policy")
        .attr("content", POLICY);
    return new BlogHtmlEmbed(document.outerHtml(), requiresNetwork, inline);
  }

  public boolean isStaticInline() {
    return staticInline != null;
  }

  // 仅用于作者预览中的转换提示。请求与导航限制始终由浏览器策略执行。
  private static boolean requiresNetwork(Document document) {
    for (var element :
        document.select(
            "script, link[rel~=^(?i:stylesheet|alternate stylesheet|icon)$], img, image, use, feImage, video, audio, source, track")) {
      for (String attr : List.of("src", "href", "xlink:href", "poster")) {
        if (networkUrl(element.attr(attr))) return true;
      }
      var candidates = SRCSET_URL.matcher(element.attr("srcset"));
      while (candidates.find()) {
        if (networkUrl(candidates.group(1))) return true;
      }
    }
    for (var element : document.select("style, [style]")) {
      if (cssUsesNetwork(element.attr(HTML_STYLE))
          || (element.normalName().equals(HTML_STYLE) && cssUsesNetwork(element.data())))
        return true;
    }
    return false;
  }

  private static boolean cssUsesNetwork(String css) {
    var urls = CSS_URL.matcher(css);
    while (urls.find()) {
      for (int i = 1; i <= urls.groupCount(); i++) {
        if (urls.group(i) != null && networkUrl(urls.group(i))) return true;
      }
    }
    return false;
  }

  private static boolean networkUrl(String value) {
    String url = value.strip().toLowerCase(Locale.ROOT);
    return !url.isEmpty()
        && !url.startsWith("#")
        && !url.startsWith("data:")
        && !url.startsWith("blob:");
  }

  void append(Element figure, HtmlEmbedAttributes attributes) {
    String figureStyle = figure.getAttribute(HTML_STYLE);
    String alignment = attributes.alignment().value();
    if ("center".equals(alignment)) figureStyle += "margin-inline:auto;";
    if ("right".equals(alignment)) figureStyle += "margin-left:auto;";
    Integer blockHeight = attributes.blockHeight().value();
    if (blockHeight != null) {
      figureStyle +=
          "height:" + blockHeight + "px;display:flex;flex-direction:column;overflow:auto;";
    }
    if (!figureStyle.isEmpty()) {
      figure.setAttribute(HTML_STYLE, figureStyle);
    }

    if (staticInline != null) {
      BlogStaticHtmlInline.appendToFigure(
          figure, staticInline, attributes.title().value(), blockHeight != null);
      return;
    }

    Element frame = figure.getOwnerDocument().createElement("iframe");
    figure.appendChild(frame);
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("referrerpolicy", NO_REFERRER);
    frame.setAttribute("title", attributes.title().value());
    frame.setAttribute("width", "100%");
    frame.setAttribute("height", String.valueOf(attributes.height().value()));
    String frameStyle = "display:block;width:100%;border:0;";
    if (blockHeight != null) {
      frameStyle += "flex:1 1 0;min-height:0;";
    }
    frame.setAttribute(HTML_STYLE, frameStyle);
    frame.setAttribute("srcdoc", srcdoc);
  }
}
