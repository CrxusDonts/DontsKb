package com.donts.backend.capture.infrastructure.web;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.capture.domain.snapshot.model.ExtractedWebPage;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class JsoupReadableExtractorTest {
  private final JsoupReadableExtractor extractor = new JsoupReadableExtractor();

  @Test
  void extractsMetadataMainArticleMarkdownAndSanitizesLinks() {
    String html =
        """
        <!doctype html>
        <html lang="zh-CN">
          <head>
            <meta property="og:title" content="深入理解收集引擎" />
            <meta property="og:description" content="一篇关于个人知识管理的工程实践。" />
            <meta property="og:site_name" content="Donts Engineering" />
            <meta property="og:image" content="/assets/hero.png" />
            <link rel="canonical" href="https://example.com/posts/capture-v2" />
            <script type="application/ld+json">
              {"@context":"https://schema.org","@graph":[{"headline":"JSONLD标题","author":{"name":"林知夏"}}]}
            </script>
            <title>深入理解收集引擎 - Donts</title>
          </head>
          <body>
            <header><nav><a href="/home">首页</a><a href="/about">关于</a></nav></header>
            <div class="cookie-banner">请接受 Cookie 并立即订阅我们的推广弹窗。</div>
            <main>
              <article class="prose">
                <h1>深入理解收集引擎</h1>
                <p>第一段正文说明<strong>收集</strong>与<em>沉淀</em>分离的重要性，包含标点，使主文得分显著高于导航栏。</p>
                <blockquote>值得长期回顾的核心判断。</blockquote>
                <pre><code class="language-java">var capture = Capture.create();</code></pre>
                <ul>
                  <li>第一要点<ul><li>嵌套子要点</li></ul></li>
                  <li>第二要点，带<a href="https://docs.example.com/guide">参考链接</a>和<a href="javascript:alert(1)">危险脚本链接</a></li>
                </ul>
                <img src="/img/diagram.webp" alt="架构图" width="800" height="450" />
                <img src="/tracker.gif" alt="pixel" width="1" height="1" />
                <table>
                  <tr><th>模块</th><th>职责</th></tr>
                  <tr><td>capture</td><td>收集引擎</td></tr>
                </table>
              </article>
            </main>
            <aside class="sidebar">相关推荐与广告链接：<a href="/1">1</a><a href="/2">2</a></aside>
            <footer>版权所有 2026</footer>
            <script>window.secret = 1;</script>
          </body>
        </html>
        """;

    ExtractedWebPage page =
        extractor.extract(
            html.getBytes(StandardCharsets.UTF_8),
            "text/html; charset=utf-8",
            URI.create("https://example.com/posts/capture-v2?utm=1"));

    assertThat(page.title()).isEqualTo("深入理解收集引擎");
    assertThat(page.description()).isEqualTo("一篇关于个人知识管理的工程实践。");
    assertThat(page.siteName()).isEqualTo("Donts Engineering");
    assertThat(page.author()).isEqualTo("林知夏");
    assertThat(page.coverImageUrl()).isEqualTo("https://example.com/assets/hero.png");
    assertThat(page.canonicalUrl()).isEqualTo("https://example.com/posts/capture-v2");

    String md = page.readableMarkdown();
    assertThat(md)
        .contains("**收集**")
        .contains("*沉淀*")
        .contains("> 值得长期回顾的核心判断。")
        .contains("```java\nvar capture = Capture.create();\n```")
        .contains("- 第一要点\n  - 嵌套子要点")
        .contains("[参考链接](https://docs.example.com/guide)")
        .contains("![架构图](https://example.com/img/diagram.webp)")
        .contains("| 模块 | 职责 |")
        .doesNotContain("请接受 Cookie")
        .doesNotContain("javascript:alert")
        .doesNotContain("tracker.gif")
        .doesNotContain("window.secret")
        .doesNotContain("# 深入理解收集引擎");
  }

  @Test
  void preservesImageSyntaxAndEscapesLiteralBracketsInsideMixedLinkLabels() {
    String html =
        """
        <article><p>Screenshot:
        <a href="https://example.com/project">Open [project]
        <strong><img src="https://example.com/shot.png" alt="view [dark]"></strong></a>
        </p></article>
        """;

    ExtractedWebPage page =
        extractor.extract(
            html.getBytes(StandardCharsets.UTF_8),
            "text/html; charset=utf-8",
            URI.create("https://example.com/page"));

    assertThat(page.readableMarkdown())
        .contains(
            "[Open \\[project\\] **![view \\[dark\\]](https://example.com/shot.png)**]"
                + "(https://example.com/project)");
  }

  @Test
  void dropsPrivateCoverUrlAndBoundsMarkdownLength() {
    String largeParagraph = "这是一段很长的中文技术文章正文，用于测试网页主文裁剪上限。".repeat(3000);
    String html =
        """
        <html>
          <head>
            <meta property="og:image" content="http://127.0.0.1/secret.png" />
            <title>超长文章</title>
          </head>
          <body><article><p>%s</p></article></body>
        </html>
        """
            .formatted(largeParagraph);

    ExtractedWebPage page =
        extractor.extract(
            html.getBytes(StandardCharsets.UTF_8),
            "text/html; charset=utf-8",
            URI.create("https://example.com/long"));

    assertThat(page.coverImageUrl()).isNull();
    assertThat(page.readableMarkdown()).isNotNull();
    assertThat(page.readableMarkdown().length())
        .isLessThanOrEqualTo(CaptureValidation.MAX_READABLE_MARKDOWN_CHARS);
  }
}
