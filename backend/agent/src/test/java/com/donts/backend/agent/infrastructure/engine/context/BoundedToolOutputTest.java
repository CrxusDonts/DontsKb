package com.donts.backend.agent.infrastructure.engine.context;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class BoundedToolOutputTest {
  @Test
  void readTextTruncatesCleanlyOnMultibyteChineseAndEmojiBoundary() {
    // 构造超过 20 KiB 的混合 3 字节中文与 4 字节 Emoji 文本（故意制造奇偶字节错位以检验边界安全）。
    String unit = "中文段落测试😀🚀✨";
    StringBuilder builder = new StringBuilder();
    while (builder.toString().getBytes(StandardCharsets.UTF_8).length < 22 * 1024) {
      builder.append(unit);
    }
    String text = builder.toString();

    BoundedToolOutput.TextSlice first = BoundedToolOutput.readText(text, 0, 16 * 1024);

    assertThat(first.truncated()).isTrue();
    assertThat(first.totalChars()).isEqualTo(text.length());
    assertThat(first.nextOffset()).isNotNull();
    assertThat(first.text().getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(16 * 1024);
    assertThat(first.text()).doesNotContain("\uFFFD");
    // 不能切破 UTF-16 代理对，且 nextOffset 精确衔接原文本剩余部分。
    assertThat(Character.isHighSurrogate(first.text().charAt(first.text().length() - 1))).isFalse();
    assertThat(text.startsWith(first.text())).isTrue();

    BoundedToolOutput.TextSlice second =
        BoundedToolOutput.readText(text, first.nextOffset(), 16 * 1024);
    assertThat(second.truncated()).isFalse();
    assertThat(second.nextOffset()).isNull();
    assertThat(second.text()).doesNotContain("\uFFFD");
    assertThat(first.text() + second.text()).isEqualTo(text);
  }

  @Test
  void commandOutputKeepsHead4KiBAndTail12KiBWithoutCorruptingUtf8() {
    StringBuilder builder = new StringBuilder();
    builder.append("HEAD_START_开头中文🚀");
    for (int i = 0; i < 700; i++) {
      builder.append("日志第").append(i).append("行：执行处理中🔥测试内容\n");
    }
    builder.append("TAIL_END_结尾堆栈异常✨");
    String text = builder.toString();
    int totalBytes = text.getBytes(StandardCharsets.UTF_8).length;
    assertThat(totalBytes).isGreaterThan(30 * 1024);

    String bounded = BoundedToolOutput.commandOutput(text);

    assertThat(bounded).startsWith("HEAD_START_开头中文🚀");
    assertThat(bounded).endsWith("TAIL_END_结尾堆栈异常✨");
    assertThat(bounded).doesNotContain("\uFFFD");
    assertThat(bounded).contains("已省略");
    assertThat(bounded).contains("字节");
    assertThat(bounded).contains("read_file");

    int markerStart = bounded.indexOf("\n[已省略 ");
    int markerEnd = bounded.indexOf("]\n", markerStart);
    assertThat(markerStart).isGreaterThan(0);
    assertThat(markerEnd).isGreaterThan(markerStart);

    String headPart = bounded.substring(0, markerStart);
    String tailPart = bounded.substring(markerEnd + 2);
    int headBytes = headPart.getBytes(StandardCharsets.UTF_8).length;
    int tailBytes = tailPart.getBytes(StandardCharsets.UTF_8).length;
    assertThat(headBytes).isLessThanOrEqualTo(BoundedToolOutput.HEAD_BYTES);
    assertThat(tailBytes).isLessThanOrEqualTo(BoundedToolOutput.TAIL_BYTES);
    assertThat(Character.isHighSurrogate(headPart.charAt(headPart.length() - 1))).isFalse();
    assertThat(Character.isLowSurrogate(tailPart.charAt(0))).isFalse();

    int expectedOmitted = totalBytes - headBytes - tailBytes;
    assertThat(bounded).contains("[已省略 " + expectedOmitted + " 字节");
  }

  @Test
  void smallOutputPassesThroughUnmodified() {
    String small = "短输出内容：hello world 🚀";
    BoundedToolOutput.TextSlice slice = BoundedToolOutput.readText(small, 0);

    assertThat(slice.text()).isEqualTo(small);
    assertThat(slice.truncated()).isFalse();
    assertThat(slice.totalChars()).isEqualTo(small.length());
    assertThat(slice.nextOffset()).isNull();

    assertThat(BoundedToolOutput.commandOutput(small)).isEqualTo(small);
  }
}
