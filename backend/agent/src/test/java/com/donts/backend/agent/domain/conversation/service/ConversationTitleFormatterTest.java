package com.donts.backend.agent.domain.conversation.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class ConversationTitleFormatterTest {
  @Test
  void placeholderStripsMarkdownSyntaxUrlsAndCollapsesWhitespace() {
    String raw =
        """
        ### **重构** `UserService` 登录流程
        > 参考 ![架构图](https://img.example.com/a.png) 和 [接口文档](https://example.com/doc)
        - 排查 https://api.example.com/v1/auth 超时
        1. [x] 保留 _重点_ 与 ~~旧逻辑~~ `agent_conversations`
        """;

    String result = ConversationTitleFormatter.placeholder(raw);

    assertThat(result)
        .doesNotContain("#", "`", "**", "~~", "https://", "\n")
        .startsWith("重构 UserService 登录流程 参考 架构图 和 接口文档");
    assertThat(result.codePointCount(0, result.length()))
        .isLessThanOrEqualTo(ConversationTitleFormatter.PLACEHOLDER_MAX_CODE_POINTS);
  }

  @Test
  void placeholderStripsFencedCodeBlockMarkersAndPreservesSnakeCaseIdentifiers() {
    String raw =
        """
        排查 agent_conversations 索引
        ```sql
        SELECT id FROM agent_conversations
        ```
        """;

    String result = ConversationTitleFormatter.placeholder(raw);

    assertThat(result).doesNotContain("```").contains("agent_conversations");
    assertThat(result.codePointCount(0, result.length()))
        .isLessThanOrEqualTo(ConversationTitleFormatter.PLACEHOLDER_MAX_CODE_POINTS);
  }

  @Test
  void placeholderTruncatesSafelyAt36UnicodeCodePointsIncludingSurrogatePairs() {
    String exact36 = "测".repeat(36);
    assertThat(ConversationTitleFormatter.placeholder(exact36)).isEqualTo(exact36);

    String emojis = "🚀".repeat(40);
    String truncated = ConversationTitleFormatter.placeholder(emojis);

    assertThat(truncated).endsWith("…");
    assertThat(truncated.codePointCount(0, truncated.length())).isEqualTo(36);
    assertValidUtf16(truncated);
  }

  @ParameterizedTest
  @CsvSource(
      delimiter = '|',
      textBlock =
          """
          请使用核心指标卡（dontskb-metrics）提炼总览：对比一下DeepSeek 1017和 miniMax h4 | 对比一下DeepSeek 1017和 miniMax h4
          请使用思维导图（dontskb-mindmap）清晰梳理：Java 虚拟线程调度机制 | Java 虚拟线程调度机制
          请使用数据图表（dontskb-chart）清晰对比呈现：2025 与 2026 季度营收 | 2025 与 2026 季度营收
          请使用时间线（dontskb-timeline）按阶段拆解：知识库 V2 迁移路线 | 知识库 V2 迁移路线
          请使用多标签页（dontskb-tabs）分方案或分视角对照：PostgreSQL 与 SQLite 选型 | PostgreSQL 与 SQLite 选型
          请使用 Mermaid 流程图/架构图清晰绘制：OAuth2 授权码时序 | OAuth2 授权码时序
          请优先使用合适的可视化组件（图表、脑图、指标卡、时间线或流程图）清晰呈现：微服务限流策略 | 微服务限流策略
          请先参考内置技能 interactive-visual，生成一个紧凑无外链的交互微件（dontskb-widget）来演示：TCP 拥塞控制窗口 | TCP 拥塞控制窗口
          请用核心指标卡（dontskb-metrics）提炼并呈现以下内容的关键结论：\\nDeepSeek 与 MiniMax 对比 | DeepSeek 与 MiniMax 对比
          请用最合适的可视化形式（思维导图、数据图表、指标卡、时间线、多标签页、Mermaid 流程图或内联交互微件）直观呈现以下内容：\\nRAG 检索重排架构 | RAG 检索重排架构
          请生成一个自包含、可交互的内联 HTML 微件（dontskb-widget），直观演示以下主题：\\n贝塞尔曲线插值 | 贝塞尔曲线插值
          """)
  void placeholderStripsVisualSlashCommandExpandedPrefixes(String rawTemplate, String expected) {
    String raw = rawTemplate.replace("\\n", "\n");
    assertThat(ConversationTitleFormatter.placeholder(raw)).isEqualTo(expected);
  }

  @Test
  void placeholderKeepsSensibleFallbackForEmptyArgVisualPrompts() {
    String mindmapFollowUp = "请把上面的内容整理成思维导图（dontskb-mindmap），保留核心结构与要点";
    String widgetFollowUp = "请先参考内置技能 interactive-visual，把上面的概念做成一个紧凑可交互的内联微件（dontskb-widget）";
    String prefixOnly = "请使用核心指标卡（dontskb-metrics）提炼总览：   ";

    assertThat(ConversationTitleFormatter.placeholder(mindmapFollowUp))
        .isNotEqualTo(ConversationTitleFormatter.DEFAULT_TITLE)
        .startsWith("请把上面的内容整理成思维导图");
    assertThat(ConversationTitleFormatter.placeholder(widgetFollowUp))
        .isNotEqualTo(ConversationTitleFormatter.DEFAULT_TITLE)
        .startsWith("请先参考内置技能 interactive-visual");
    assertThat(ConversationTitleFormatter.placeholder(prefixOnly))
        .isEqualTo("请使用核心指标卡（dontskb-metrics）提炼总览：");
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(strings = {"   \n\t  ", "```\n```", "https://example.com/only-link", "> - ** **"})
  void placeholderFallsBackToDefaultTitleWhenBlankAfterCleaning(String raw) {
    assertThat(ConversationTitleFormatter.placeholder(raw))
        .isEqualTo(ConversationTitleFormatter.DEFAULT_TITLE);
  }

  @Test
  void sanitizeGeneratedKeepsFirstNonBlankLineAndStripsPrefixesQuotesMarkdownAndPunctuation() {
    String raw = "\n\n  **标题：「优化 PostgreSQL 索引查询。」**\n说明：总结了用户的核心需求";

    assertThat(ConversationTitleFormatter.sanitizeGenerated(raw)).isEqualTo("优化 PostgreSQL 索引查询");
    assertThat(
            ConversationTitleFormatter.sanitizeGenerated(
                "### Title: \"Migrate Auth to Bearer Tokens!\""))
        .isEqualTo("Migrate Auth to Bearer Tokens");
    assertThat(ConversationTitleFormatter.sanitizeGenerated("《Spring Boot 配置排查》？"))
        .isEqualTo("Spring Boot 配置排查");
    assertThat(ConversationTitleFormatter.sanitizeGenerated("`Docker   部署指南:`"))
        .isEqualTo("Docker 部署指南");
  }

  @Test
  void sanitizeGeneratedTruncatesOver48CodePointsWithoutBreakingSurrogatePairs() {
    String longTitle = "🚀".repeat(55);

    String sanitized = ConversationTitleFormatter.sanitizeGenerated(longTitle);

    assertThat(sanitized).isNotNull();
    assertThat(sanitized.codePointCount(0, sanitized.length())).isEqualTo(48);
    assertValidUtf16(sanitized);
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(
      strings = {"   ", "a", "好", "。", "「a」", "标题：？", "合法\u0000标题", "孤立\uD83D代理", "孤立\uDE00代理"})
  void sanitizeGeneratedRejectsInvalidBlankTooShortOrCorruptedText(String raw) {
    assertThat(ConversationTitleFormatter.sanitizeGenerated(raw)).isNull();
  }

  private static void assertValidUtf16(String text) {
    for (int i = 0; i < text.length(); i++) {
      char ch = text.charAt(i);
      if (Character.isHighSurrogate(ch)) {
        assertThat(i + 1).isLessThan(text.length());
        assertThat(Character.isLowSurrogate(text.charAt(i + 1))).isTrue();
        i++;
      } else {
        assertThat(Character.isLowSurrogate(ch)).isFalse();
      }
    }
  }
}
