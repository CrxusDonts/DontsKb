package com.donts.backend.capture.infrastructure.web;

import com.donts.backend.capture.application.snapshot.port.WebPageExtractor;
import com.donts.backend.capture.domain.snapshot.model.ExtractedWebPage;
import com.donts.backend.capture.domain.snapshot.model.SnapshotError;
import com.donts.backend.capture.domain.snapshot.model.SnapshotFailure;
import com.donts.backend.capture.infrastructure.web.HtmlMetadataExtractor.WebMetadata;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;
import org.springframework.stereotype.Component;

/**
 * 纯本地 HTML 解析与 Readability 主文打分、Markdown 转换器编排入口。
 */
@Component
public class JsoupReadableExtractor implements WebPageExtractor {
  /**
   * 限制 HTML DOM 嵌套深度，防止极端嵌套文档耗尽栈空间。
   */
  private static final int MAX_HTML_DEPTH = 100;

  /**
   * 常见 HTTP Content-Type charset 匹配模式。
   */
  private static final Pattern CHARSET_PATTERN =
      Pattern.compile("charset=([^;\\s\"]+)", Pattern.CASE_INSENSITIVE);

  @Override
  public ExtractedWebPage extract(byte[] bytes, String contentType, URI source) {
    if (bytes == null || bytes.length == 0) {
      throw new SnapshotFailure(SnapshotError.PARSE_ERROR);
    }
    Document document = parseDocument(bytes, contentType, source);
    WebMetadata metadata = HtmlMetadataExtractor.extract(document, source);
    Element mainContainer = ReadabilityContentSelector.selectMainContainer(document);
    String readableMarkdown = HtmlToMarkdownRenderer.render(mainContainer, metadata.title());

    ExtractedWebPage.ExtractedWebPageBuilder builder = ExtractedWebPage.builder();
    builder.title(metadata.title());
    builder.description(metadata.description());
    builder.siteName(metadata.siteName());
    builder.author(metadata.author());
    builder.coverImageUrl(metadata.coverImageUrl());
    builder.canonicalUrl(metadata.canonicalUrl());
    builder.readableMarkdown(readableMarkdown);
    return builder.build();
  }

  private static Document parseDocument(byte[] bytes, String contentType, URI source) {
    try {
      String charset = extractCharset(contentType);
      return Jsoup.parse(
          new ByteArrayInputStream(bytes),
          charset,
          source.toString(),
          Parser.htmlParser().setMaxDepth(MAX_HTML_DEPTH));
    } catch (IOException | RuntimeException _) {
      throw new SnapshotFailure(SnapshotError.PARSE_ERROR);
    }
  }

  private static String extractCharset(String contentType) {
    if (contentType == null) {
      return null;
    }
    Matcher matcher = CHARSET_PATTERN.matcher(contentType);
    if (!matcher.find()) {
      return null;
    }
    try {
      return Charset.forName(matcher.group(1).trim()).name();
    } catch (RuntimeException _) {
      return StandardCharsets.UTF_8.name();
    }
  }
}
