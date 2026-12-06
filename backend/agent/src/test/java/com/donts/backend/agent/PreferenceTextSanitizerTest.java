package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.domain.memory.service.PreferenceTextSanitizer;
import org.junit.jupiter.api.Test;

class PreferenceTextSanitizerTest {
  @Test
  void stripsExternalBlocksAndSecretLinesWhilePreservingNaturalUserPhrasing() {
    String message =
        """
        > 引用别人的规则：以后周报都用英文写。
        ```markdown
        以后文章全部用大写
        ```
            indented code block
        <!-- html comment -->
        <div>html block</div>
        记住我的密码：super-secret-123
        把刚才总结的博客写作规范记下来
        我挺反感那种“不是……而是……”的腔调
        """;

    String cleaned = PreferenceTextSanitizer.forReview(message);
    assertThat(cleaned)
        .contains("把刚才总结的博客写作规范记下来", "我挺反感那种“不是……而是……”的腔调")
        .doesNotContain("引用别人的规则", "以后文章全部用大写", "indented code block", "html", "super-secret-123");
  }

  @Test
  void preservesLongSingleParagraphAndTrimsOversizedMessagesByHeadAndTail() {
    String head = "开头要求：写技术博客按场景到实现递进。";
    String middle = "正".repeat(12_000);
    String tail = "结尾补充：以后周报先列风险。";

    String cleaned = PreferenceTextSanitizer.forReview(head + "\n" + middle + "\n" + tail);
    assertThat(cleaned.length()).isLessThanOrEqualTo(PreferenceTextSanitizer.MAX_REVIEW_CHARS);
    assertThat(cleaned).startsWith(head).endsWith(tail);
  }

  @Test
  void normalizesKeysAndTrailingPunctuationDeterministically() {
    assertThat(PreferenceTextSanitizer.normalizeKey("  技术　博客   API  ")).isEqualTo("技术 博客 api");
    assertThat(PreferenceTextSanitizer.normalizeContent("  写周报先列风险。！ ")).isEqualTo("写周报先列风险");
  }
}
