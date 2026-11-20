package com.donts.backend.agent.infrastructure.content.source;

import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.artifact.port.ArtifactSources;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.parser.Parser;
import org.springframework.stereotype.Component;

/**
 * 只解析受控格式；HTML永不进入服务端浏览器。
 */
@Component
public final class NativeArtifactSources implements ArtifactSources {
  /**
   * HTML 根文档标签名。
   */
  private static final String TAG_HTML = "html";

  /**
   * 源码字段诊断路径指针。
   */
  private static final String SOURCE_POINTER = "/source";

  private static ValidatedSource html(String source, boolean externalResources) {
    Parser parser = Parser.htmlParser().setTrackPosition(true);
    Document parsed = Jsoup.parse(source, "", parser);
    if (parsed.selectFirst(TAG_HTML) == null
        || !parsed.selectFirst(TAG_HTML).sourceRange().isTracked()
        || parsed.selectFirst(TAG_HTML).sourceRange().isImplicit()
        || parsed.body() == null
        || !parsed.body().sourceRange().isTracked()
        || parsed.body().sourceRange().isImplicit()) {
      throw issue(
          ArtifactIssueCode.HTML_DOCUMENT_REQUIRED, "提供完整html/body文档源码，不是Markdown围栏或HTML片段。");
    }
    List<MarkdownWarning> warnings = new ArrayList<>();
    warnings.add(HtmlWarningCode.HTML_STRUCTURE_ONLY.toWarning());
    if (!externalResources && !parsed.select("[src],[srcset],[href],style").isEmpty()) {
      warnings.add(HtmlWarningCode.HTML_EXTERNAL_RESOURCES_BLOCKED.toWarning());
    }
    if (externalResources) {
      warnings.add(HtmlWarningCode.HTML_EXTERNAL_RESOURCES_DECLARED.toWarning());
    }
    return new ValidatedSource(source, List.of(), warnings);
  }

  static ArtifactSourceException issue(ArtifactIssueCode code, String message) {
    return new ArtifactSourceException(
        new DraftIssue(code.getCode(), SOURCE_POINTER, message, null, Map.of()));
  }

  @Override
  public ValidatedSource validate(ArtifactKind kind, String source, boolean externalResources) {
    if (source == null
        || source.isBlank()
        || source.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(source)) {
      throw issue(ArtifactIssueCode.SOURCE_ENCODING_INVALID, "源码必须是非空、无NUL的完整UTF-8文本。");
    }
    if (kind == ArtifactKind.IMAGE) {
      throw issue(ArtifactIssueCode.SOURCE_ENCODING_INVALID, "图片作品必须通过沙箱路径提供原始位图字节。");
    }
    int maximum =
        switch (kind) {
          case MERMAID -> 65536;
          case DRAWIO -> 2 * 1024 * 1024;
          case HTML -> 5 * 1024 * 1024;
          case IMAGE -> 6 * 1024 * 1024;
        };
    if (source.getBytes(StandardCharsets.UTF_8).length > maximum
        || kind == ArtifactKind.MERMAID && source.length() > 50000) {
      throw issue(ArtifactIssueCode.SOURCE_BUDGET_EXCEEDED, "源码超过当前作品预算，请缩小作品。");
    }
    return switch (kind) {
      case DRAWIO -> new ValidatedSource(source, new DrawioSourceReader().pages(source), List.of());
      case MERMAID -> new ValidatedSource(source, List.of(), List.of());
      case HTML -> html(source, externalResources);
      case IMAGE -> throw issue(ArtifactIssueCode.SOURCE_ENCODING_INVALID, "图片作品仅接受位图字节。");
    };
  }
}
