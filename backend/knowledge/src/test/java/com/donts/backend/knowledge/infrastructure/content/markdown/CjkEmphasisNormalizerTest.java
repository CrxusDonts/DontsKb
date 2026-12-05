package com.donts.backend.knowledge.infrastructure.content.markdown;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import java.time.Duration;
import org.junit.jupiter.api.Test;

class CjkEmphasisNormalizerTest {

  @Test
  void normalizesBoldWrappingFullwidthQuotesAndStripsSentinelsCleanly() {
    String source = "拿**“训练算力 GB200”**对比**“车载推理 Thor”**：";
    CjkEmphasisNormalizer.Result result = CjkEmphasisNormalizer.normalize(source);
    assertThat(result.insertedSentinel()).isTrue();
    assertThat(result.normalized()).isNotEqualTo(source);
    assertThat(CjkEmphasisNormalizer.stripSentinels(result.normalized())).isEqualTo(source);
  }

  @Test
  void normalizesBoldEndingWithFullwidthParenthesisAndDoubleUnderscore() {
    String paren = "秒的**动作块（Action Chunk）**写入";
    CjkEmphasisNormalizer.Result parenResult = CjkEmphasisNormalizer.normalize(paren);
    assertThat(parenResult.insertedSentinel()).isTrue();
    assertThat(CjkEmphasisNormalizer.stripSentinels(parenResult.normalized())).isEqualTo(paren);

    String underscore = "拿__“重点”__对比";
    CjkEmphasisNormalizer.Result underscoreResult = CjkEmphasisNormalizer.normalize(underscore);
    assertThat(underscoreResult.insertedSentinel()).isTrue();
    assertThat(CjkEmphasisNormalizer.stripSentinels(underscoreResult.normalized()))
        .isEqualTo(underscore);
  }

  @Test
  void leavesOutsidePunctuationNormalBoldAndPureAsciiUntouched() {
    for (String unchanged :
        new String[] {
          "",
          "普通文本没有加粗",
          "拿 **“训练算力 GB200”** 对比",
          "【标签】**标题**",
          "**标题**（备注）",
          "中文（**加粗**）结束",
          "注意：**重点**",
          "foo__bar__baz",
          "foo**\"bar\"**baz",
          "单星*斜体*不动"
        }) {
      CjkEmphasisNormalizer.Result result = CjkEmphasisNormalizer.normalize(unchanged);
      assertThat(result.insertedSentinel()).as("input: %s", unchanged).isFalse();
      assertThat(result.normalized()).as("input: %s", unchanged).isEqualTo(unchanged);
    }
  }

  @Test
  void preservesFencedCodeIndentedCodeInlineCodeAndEscapedStars() {
    String fencedBackticks = "```markdown\n拿**“A”**对\n```";
    assertThat(CjkEmphasisNormalizer.normalize(fencedBackticks).insertedSentinel()).isFalse();

    String fencedTildes = "~~~markdown\n秒的**动作块（Action Chunk）**写入\n~~~";
    assertThat(CjkEmphasisNormalizer.normalize(fencedTildes).insertedSentinel()).isFalse();

    String indentedCode = "段落\n\n    拿**“A”**对\n";
    assertThat(CjkEmphasisNormalizer.normalize(indentedCode).insertedSentinel()).isFalse();

    String inlineCode = "文本 `拿**“A”**对` 和 ``拿**“B”**`对`` 结束";
    assertThat(CjkEmphasisNormalizer.normalize(inlineCode).insertedSentinel()).isFalse();

    String multiLineInlineCode = "文本 `第一行\n拿**“A”**对` 结束";
    assertThat(CjkEmphasisNormalizer.normalize(multiLineInlineCode).insertedSentinel()).isFalse();

    String escaped = "拿\\**“A”\\**对 和 拿\\*\\*“B”\\*\\*对";
    assertThat(CjkEmphasisNormalizer.normalize(escaped).insertedSentinel()).isFalse();

    String listFence = "- ```text\n  拿**“代码”**对\n  ```";
    assertThat(CjkEmphasisNormalizer.normalize(listFence).insertedSentinel()).isFalse();
  }

  @Test
  void handlesMultiLineBoldBlockquotesTablesAndCrlfLineEndings() {
    String quoteBoundary = "未闭合**粗\n> 拿**“正文”**对";
    CjkEmphasisNormalizer.Result boundaryResult = CjkEmphasisNormalizer.normalize(quoteBoundary);
    assertThat(boundaryResult.insertedSentinel()).isTrue();
    assertThat(CjkEmphasisNormalizer.stripSentinels(boundaryResult.normalized()))
        .isEqualTo(quoteBoundary);
    assertThat(boundaryResult.normalized())
        .startsWith("未闭合**粗\n> 拿\uE000\u200A**“正文”**\u200A\uE001对");
    String multiLine = "拿**“跨行\r\n加粗”**对比";
    CjkEmphasisNormalizer.Result multiLineResult = CjkEmphasisNormalizer.normalize(multiLine);
    assertThat(multiLineResult.insertedSentinel()).isTrue();
    assertThat(CjkEmphasisNormalizer.stripSentinels(multiLineResult.normalized()))
        .isEqualTo(multiLine);

    String blockquote = "> 拿**“跨行\n> 加粗”**对比\n>\n> ```text\n> 拿**“代码”**对\n> ```";
    CjkEmphasisNormalizer.Result quoteResult = CjkEmphasisNormalizer.normalize(blockquote);
    assertThat(quoteResult.insertedSentinel()).isTrue();
    assertThat(CjkEmphasisNormalizer.stripSentinels(quoteResult.normalized()))
        .isEqualTo(blockquote);
    assertThat(quoteResult.normalized()).contains("> 拿**“代码”**对");

    String table = "| 列一 | 列二 |\n| --- | --- |\n| 拿**“A”**对 | 秒的**动作块（B）**写 |";
    CjkEmphasisNormalizer.Result tableResult = CjkEmphasisNormalizer.normalize(table);
    assertThat(tableResult.insertedSentinel()).isTrue();
    assertThat(CjkEmphasisNormalizer.stripSentinels(tableResult.normalized())).isEqualTo(table);
  }

  @Test
  void handlesManyUnclosedBackticksInLinearTime() {
    String pathological = "` ".repeat(20_000) + "拿**“A”**对";
    assertTimeoutPreemptively(
        Duration.ofSeconds(2),
        () -> {
          CjkEmphasisNormalizer.Result result = CjkEmphasisNormalizer.normalize(pathological);
          assertThat(result.insertedSentinel()).isTrue();
          assertThat(CjkEmphasisNormalizer.stripSentinels(result.normalized()))
              .isEqualTo(pathological);
        });
  }
}
