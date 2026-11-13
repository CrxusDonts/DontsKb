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
   * 固定协议字面量。
   */
  private static final String FIELD_HTML = "html";

  @Override
  public ValidatedSource validate(ArtifactKind kind, String source, boolean externalResources) {
    if (source == null
        || source.isBlank()
        || source.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(source)) {
      throw issue("SOURCE_ENCODING_INVALID", "源码必须是非空、无NUL的完整UTF-8文本。");
    }
    int maximum =
        switch (kind) {
          case MERMAID -> 65536;
          case DRAWIO -> 2 * 1024 * 1024;
          case HTML -> 5 * 1024 * 1024;
        };
    if (source.getBytes(StandardCharsets.UTF_8).length > maximum
        || kind == ArtifactKind.MERMAID && source.length() > 50000) {
      throw issue("SOURCE_BUDGET_EXCEEDED", "源码超过当前作品预算，请缩小作品。");
    }
    return switch (kind) {
      case DRAWIO -> new ValidatedSource(source, new DrawioSourceReader().pages(source), List.of());
      case MERMAID -> new ValidatedSource(source, List.of(), List.of());
      case HTML -> html(source, externalResources);
    };
  }

  private static ValidatedSource html(String source, boolean externalResources) {
    Parser parser = Parser.htmlParser().setTrackPosition(true);
    Document parsed = Jsoup.parse(source, "", parser);
    if (parsed.selectFirst(FIELD_HTML) == null
        || !parsed.selectFirst(FIELD_HTML).sourceRange().isTracked()
        || parsed.selectFirst(FIELD_HTML).sourceRange().isImplicit()
        || parsed.body() == null
        || !parsed.body().sourceRange().isTracked()
        || parsed.body().sourceRange().isImplicit()) {
      throw issue("HTML_DOCUMENT_REQUIRED", "提供完整html/body文档源码，不是Markdown围栏或HTML片段。");
    }
    List<MarkdownWarning> warnings = new ArrayList<>();
    warnings.add(new MarkdownWarning("HTML_STRUCTURE_ONLY", "仅核实源码结构与声明，服务端未执行作品脚本或验证运行效果。"));
    if (!externalResources && !parsed.select("[src],[srcset],[href],style").isEmpty()) {
      warnings.add(
          new MarkdownWarning("HTML_EXTERNAL_RESOURCES_BLOCKED", "该作品声明禁用外部资源，隔离预览会阻止网络依赖。"));
    }
    if (externalResources) {
      warnings.add(
          new MarkdownWarning(
              "HTML_EXTERNAL_RESOURCES_DECLARED", "作品显式允许经客户端隔离规则检查的外部资源，批准前需核对该声明。"));
    }
    return new ValidatedSource(source, List.of(), warnings);
  }

  static ArtifactSourceException issue(String code, String message) {
    return new ArtifactSourceException(new DraftIssue(code, "/source", message, null, Map.of()));
  }
}
