package com.donts.backend.agent.application.conversation;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.task.port.StreamSink;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;

class MaterialCitationCanonicalizerTest {
  private static final String UUID_1 = "51bec8fe-d019-4bc4-8aaf-c6620c96645c";
  private static final String UUID_14 = "d128b09b-239c-4943-9839-5a5b6d491a82";

  @Test
  void canonicalizeMarkdownExpandsShortHandlesOutsideCodeBlocksAndInlineCode() {
    Map<String, String> handles = Map.of("m1", UUID_1, "m14", UUID_14);
    String markdown =
        """
        参考 [Codex 沙箱](dontskb-material:m1) 与 [Jetson 报告](dontskb-material:m14)。
        行内代码示例：`[示例](dontskb-material:m1)` 不应展开。
        未知句柄 [缺失](dontskb-material:m99) 保持原样以便核验报错。

        ```markdown
        [代码块](dontskb-material:m14)
        ```

        [ref]: dontskb-material:m1
        """;
    String actual = MaterialCitationCanonicalizer.canonicalizeMarkdown(markdown, handles::get);
    assertThat(actual)
        .contains("[Codex 沙箱](dontskb-material:" + UUID_1 + ")")
        .contains("[Jetson 报告](dontskb-material:" + UUID_14 + ")")
        .contains("`[示例](dontskb-material:m1)`")
        .contains("[缺失](dontskb-material:m99)")
        .contains("[代码块](dontskb-material:m14)")
        .contains("[ref]: dontskb-material:" + UUID_1);
  }

  @Test
  void streamingRewriterHandlesSplitChunksWithoutHoldingNormalProse() {
    Map<String, String> handles = Map.of("m1", UUID_1, "m14", UUID_14);
    StringBuilder emitted = new StringBuilder();
    List<String> thinking = new ArrayList<>();
    AtomicBoolean boundaryCalled = new AtomicBoolean();
    StreamSink delegate =
        new StreamSink() {
          @Override
          public void accept(String text) {
            emitted.append(text);
          }

          @Override
          public void thinking(String text) {
            thinking.add(text);
          }

          @Override
          public void boundary() {
            boundaryCalled.set(true);
          }
        };

    CitationRewritingStreamSink sink = new CitationRewritingStreamSink(delegate, handles::get);
    sink.thinking("思考过程");
    sink.accept("这是一段普通正文。");
    assertThat(emitted.toString()).isEqualTo("这是一段普通正文。");

    sink.accept("详见 [博客](dontskb-mat");
    sink.accept("erial:m1");
    sink.accept("4) 与 ");
    sink.accept("[另一篇](dontskb-material:m1");
    sink.boundary();

    assertThat(thinking).containsExactly("思考过程");
    assertThat(boundaryCalled).isTrue();
    assertThat(emitted.toString())
        .isEqualTo(
            "这是一段普通正文。详见 [博客](dontskb-material:"
                + UUID_14
                + ") 与 [另一篇](dontskb-material:"
                + UUID_1);
  }
}
