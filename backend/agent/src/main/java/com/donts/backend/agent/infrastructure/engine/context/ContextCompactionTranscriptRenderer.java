package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import java.util.List;
import java.util.Locale;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * 将待压缩的前缀历史消息序列化为脱敏、有界的摘要输入转录文本，并格式化面向时间线展示的 Token 计数。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class ContextCompactionTranscriptRenderer {
  /**
   * 喂给摘要模型的历史文本最大字符数，避免摘要请求自身再次超窗。
   */
  private static final int MAX_TRANSCRIPT_CHARS = 240_000;

  /**
   * 单条工具返回在摘要转录中的最大字符数。
   */
  private static final int MAX_SINGLE_BLOCK_CHARS = 16_000;

  /**
   * 将前缀消息列表格式化为有界纯文本转录，跳过内部思考块并省略内联图片字节。
   *
   * @param messages 待压缩的前缀历史消息
   * @return 脱敏且不超过字符上限的转录正文
   */
  static String formatTranscript(List<Msg> messages) {
    StringBuilder out = new StringBuilder();
    for (Msg message : messages) {
      if (out.length() >= MAX_TRANSCRIPT_CHARS) {
        break;
      }
      String section = renderMessage(message);
      if (StringUtils.isBlank(section)) {
        continue;
      }
      int remaining = MAX_TRANSCRIPT_CHARS - out.length();
      if (section.length() > remaining) {
        out.append(TraceText.limit(section, remaining));
        break;
      }
      out.append(section).append('\n');
    }
    return out.toString().strip();
  }

  /**
   * 将释放的 Token 数量格式化为紧凑人类可读标签（如 {@code 4.2k} 或 {@code 18k}）。
   *
   * @param tokens Token 数量
   * @return 紧凑文本表示
   */
  static String formatTokenCount(int tokens) {
    if (tokens >= 1000) {
      double thousands = tokens / 1000.0;
      return thousands >= 10.0
          ? String.format(Locale.ROOT, "%.0fk", thousands)
          : String.format(Locale.ROOT, "%.1fk", thousands);
    }
    return String.valueOf(tokens);
  }

  private static String renderMessage(Msg message) {
    StringBuilder part = new StringBuilder();
    String roleLabel = message.getRole() == null ? "UNKNOWN" : message.getRole().name();
    part.append('[').append(roleLabel).append("]\n");
    for (ContentBlock block : message.getContent()) {
      appendRenderedBlock(part, block);
    }
    return part.toString();
  }

  private static void appendRenderedBlock(StringBuilder part, ContentBlock block) {
    if (block instanceof ThinkingBlock) {
      return;
    }
    if (block instanceof TextBlock text && StringUtils.isNotBlank(text.getText())) {
      part.append(boundBlock(text.getText())).append('\n');
    } else if (block instanceof ToolUseBlock call) {
      String args = call.getInput() == null ? "{}" : JsonUtils.toJson(call.getInput());
      part.append("TOOL_CALL ")
          .append(call.getName())
          .append(" (id=")
          .append(call.getId())
          .append("): ")
          .append(boundBlock(args))
          .append('\n');
    } else if (block instanceof ToolResultBlock result) {
      part.append("TOOL_RESULT ")
          .append(result.getName())
          .append(" (id=")
          .append(result.getId())
          .append(", state=")
          .append(result.getState())
          .append("): ")
          .append(renderToolResultOutput(result))
          .append('\n');
    } else if (block instanceof ImageBlock) {
      part.append("[image omitted]\n");
    }
  }

  private static String renderToolResultOutput(ToolResultBlock result) {
    if (CollectionUtils.isEmpty(result.getOutput())) {
      return "";
    }
    StringBuilder out = new StringBuilder();
    for (ContentBlock block : result.getOutput()) {
      if (block instanceof TextBlock text && text.getText() != null) {
        out.append(text.getText());
      } else if (block instanceof ImageBlock) {
        out.append("[image]");
      }
    }
    return boundBlock(out.toString());
  }

  private static String boundBlock(String raw) {
    String safe = TraceText.scrub(raw);
    if (safe.length() <= MAX_SINGLE_BLOCK_CHARS) {
      return safe;
    }
    return TraceText.limit(safe, MAX_SINGLE_BLOCK_CHARS) + "…[truncated]";
  }
}
