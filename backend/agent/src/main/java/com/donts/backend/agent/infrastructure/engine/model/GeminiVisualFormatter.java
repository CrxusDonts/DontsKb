package com.donts.backend.agent.infrastructure.engine.model;

import com.google.genai.types.Content;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.extensions.model.gemini.formatter.GeminiChatFormatter;
import java.util.ArrayList;
import java.util.List;

/** Gemini 工具结果保留结构化回执，图片作为同轮的原生图片输入发送。 */
final class GeminiVisualFormatter extends GeminiChatFormatter {
  @Override
  protected List<Content> doFormat(List<Msg> messages) {
    List<Msg> projected = new ArrayList<>(messages.size());
    List<ContentBlock> visuals = new ArrayList<>();
    for (Msg message : messages) {
      if (message.getContent().stream().noneMatch(ToolResultBlock.class::isInstance)) {
        appendVisuals(projected, visuals);
        projected.add(message);
        continue;
      }
      List<ContentBlock> content = new ArrayList<>(message.getContent().size());
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ToolResultBlock result) {
          content.add(projectToolResult(result, visuals));
        } else {
          content.add(block);
        }
      }
      projected.add(message.withContent(content));
    }
    appendVisuals(projected, visuals);
    return super.doFormat(projected);
  }

  private static ToolResultBlock projectToolResult(
      ToolResultBlock result, List<ContentBlock> visuals) {
    List<ImageBlock> images =
        result.getOutput().stream()
            .filter(ImageBlock.class::isInstance)
            .map(ImageBlock.class::cast)
            .toList();
    if (images.isEmpty()) {
      return result;
    }
    TextBlock label = TextBlock.builder().text("工具 " + result.getName() + " 返回的图片（资料）").build();
    visuals.add(label);
    visuals.addAll(images);
    List<ContentBlock> remaining =
        result.getOutput().stream().filter(block -> !(block instanceof ImageBlock)).toList();
    return new ToolResultBlock(
        result.getId(), result.getName(), remaining, result.getMetadata(), result.getState());
  }

  private static void appendVisuals(List<Msg> projected, List<ContentBlock> visuals) {
    if (!visuals.isEmpty()) {
      // 并行工具的回执全部排在图片前，保持调用和回执的顺序。
      Msg images = Msg.builder().role(MsgRole.USER).content(List.copyOf(visuals)).build();
      projected.add(images);
      visuals.clear();
    }
  }
}
