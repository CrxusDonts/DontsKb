package com.donts.backend.agent.domain.conversation.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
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
