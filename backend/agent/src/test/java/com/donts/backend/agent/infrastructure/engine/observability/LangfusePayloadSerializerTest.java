package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.DataBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class LangfusePayloadSerializerTest {

  @Test
  void preservesUnredactedTextThinkingAndToolCallsWhileReplacingBinaryBase64() {
    String sensitiveBusinessText = "密码策略说明：token 轮换周期为 30 天，包含完整提示词正文。";
    Msg system = Msg.builder().role(MsgRole.SYSTEM).textContent("你是 DontsKb 助手。").build();
    Msg user =
        Msg.builder()
            .role(MsgRole.USER)
            .content(
                List.of(
                    TextBlock.builder().text(sensitiveBusinessText).build(),
                    ImageBlock.builder()
                        .source(
                            Base64Source.builder()
                                .mediaType("image/png")
                                .data("iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB")
                                .build())
                        .build(),
                    DataBlock.builder()
                        .name("chart.pdf")
                        .source(
                            Base64Source.builder()
                                .mediaType("application/pdf")
                                .data("JVBERi0xLjQK")
                                .build())
                        .build()))
            .build();
    Msg assistant =
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .content(
                List.of(
                    ThinkingBlock.builder().thinking("先查知识库再回复").build(),
                    ToolUseBlock.builder()
                        .id("call-1")
                        .name("search_knowledge")
                        .input(Map.of("query", "token 轮换"))
                        .build()))
            .build();
    Msg toolResult =
        Msg.builder()
            .role(MsgRole.TOOL)
            .content(
                List.of(
                    ToolResultBlock.builder()
                        .id("call-1")
                        .name("search_knowledge")
                        .output(List.of(TextBlock.builder().text("命中文档 #42").build()))
                        .build()))
            .build();
    ToolSchema toolSchema =
        ToolSchema.builder()
            .name("search_knowledge")
            .description("检索知识库")
            .parameters(Map.of("type", "object"))
            .build();

    String json =
        LangfusePayloadSerializer.serializeModelInput(
            List.of(system, user, assistant, toolResult), List.of(toolSchema));

    assertThat(json).contains(sensitiveBusinessText);
    assertThat(json).contains("先查知识库再回复");
    assertThat(json).contains("search_knowledge");
    assertThat(json).contains("命中文档 #42");
    assertThat(json).contains("image/png");
    assertThat(json).contains("application/pdf");
    assertThat(json).doesNotContain("iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB");
    assertThat(json).doesNotContain("JVBERi0xLjQK");

    @SuppressWarnings("unchecked")
    Map<String, Object> parsed = JsonUtils.fromJson(json, Map.class);
    assertThat(parsed).containsKeys("messages", "tools");
  }

  @Test
  void serializesMessagesArrayDirectlyWhenNoToolsProvided() {
    Msg user = Msg.builder().role(MsgRole.USER).textContent("你好").build();
    String json = LangfusePayloadSerializer.serializeModelInput(List.of(user), List.of());

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> parsed = JsonUtils.fromJson(json, List.class);
    assertThat(parsed).hasSize(1);
    assertThat(parsed.getFirst()).containsEntry("role", "user").containsEntry("content", "你好");
  }

  @Test
  void serializesModelOutputWithThinkingTextToolCallsAndFinishReason() {
    ToolUseBlock call =
        ToolUseBlock.builder()
            .id("call-2")
            .name("read_document")
            .input(Map.of("documentId", "doc-9"))
            .build();
    String json =
        LangfusePayloadSerializer.serializeModelOutput("正在读取", "思考过程", List.of(call), "stop");

    @SuppressWarnings("unchecked")
    Map<String, Object> parsed = JsonUtils.fromJson(json, Map.class);
    assertThat(parsed)
        .containsEntry("role", "assistant")
        .containsEntry("content", "正在读取")
        .containsEntry("thinking", "思考过程")
        .containsEntry("finish_reason", "stop");
    assertThat(parsed).containsKey("tool_calls");
  }
}
