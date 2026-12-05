package com.donts.backend.agent.infrastructure.engine.observability;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.DataBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.Source;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.message.URLSource;
import io.agentscope.core.model.ToolSchema;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * 将 AgentScope 消息、工具定义与流式响应序列化为 Langfuse 可直接展示的完整 JSON 载荷。
 *
 * <p>文本、思考与工具结构化数据全量保留不脱敏；仅将内联二进制图片/数据块的原始 Base64 替换为结构化占位元信息， 避免单条 OTLP 请求体过大。
 */
public final class LangfusePayloadSerializer {
  /** 角色字段名。 */
  private static final String FIELD_ROLE = "role";

  /** 正文字段名。 */
  private static final String FIELD_CONTENT = "content";

  /** 思考字段名。 */
  private static final String FIELD_THINKING = "thinking";

  /** 助手工具调用字段名。 */
  private static final String FIELD_TOOL_CALLS = "tool_calls";

  /** 工具调用标识字段名。 */
  private static final String FIELD_TOOL_CALL_ID = "tool_call_id";

  /** 工具或附件名称字段名。 */
  private static final String FIELD_NAME = "name";

  /** 类型字段名。 */
  private static final String FIELD_TYPE = "type";

  /** 结束原因字段名。 */
  private static final String FIELD_FINISH_REASON = "finish_reason";

  /** 媒体类型字段名。 */
  private static final String FIELD_MEDIA_TYPE = "media_type";

  /** 省略字节数字段名。 */
  private static final String FIELD_OMITTED_BYTES = "omitted_bytes";

  /** 二进制来源字段名。 */
  private static final String FIELD_SOURCE = "source";

  /** URL 引用字段名。 */
  private static final String FIELD_URL = "url";

  /** 助手角色编码。 */
  private static final String ROLE_ASSISTANT = "assistant";

  /** 工具角色编码。 */
  private static final String ROLE_TOOL = "tool";

  private LangfusePayloadSerializer() {}

  /**
   * 序列化发往模型的完整输入（含消息序列及可选工具定义）。
   *
   * @param messages 发往模型的完整消息列表
   * @param tools 可选工具定义列表
   * @return UTF-8 JSON 字符串
   */
  public static String serializeModelInput(List<Msg> messages, List<ToolSchema> tools) {
    List<Map<String, Object>> serializedMessages = new ArrayList<>();
    if (messages != null) {
      for (Msg message : messages) {
        if (message != null) {
          serializedMessages.addAll(serializeMessage(message));
        }
      }
    }
    if (CollectionUtils.isEmpty(tools)) {
      return serializeJson(serializedMessages);
    }
    List<Map<String, Object>> serializedTools = new ArrayList<>();
    for (ToolSchema schema : tools) {
      if (schema != null) {
        serializedTools.add(serializeToolSchema(schema));
      }
    }
    Map<String, Object> envelope = new LinkedHashMap<>();
    envelope.put("messages", serializedMessages);
    envelope.put("tools", serializedTools);
    return serializeJson(envelope);
  }

  /**
   * 序列化模型单轮完整输出（正文、思考、工具调用与结束原因）。
   *
   * @param text 助手正文输出
   * @param thinking 助手思考文本
   * @param toolCalls 助手发起的工具调用列表
   * @param finishReason 模型结束原因
   * @return UTF-8 JSON 字符串
   */
  public static String serializeModelOutput(
      String text, String thinking, List<ToolUseBlock> toolCalls, String finishReason) {
    Map<String, Object> output = new LinkedHashMap<>();
    output.put(FIELD_ROLE, ROLE_ASSISTANT);
    if (StringUtils.isNotEmpty(text)) {
      output.put(FIELD_CONTENT, text);
    }
    if (StringUtils.isNotEmpty(thinking)) {
      output.put(FIELD_THINKING, thinking);
    }
    if (!CollectionUtils.isEmpty(toolCalls)) {
      output.put(FIELD_TOOL_CALLS, serializeToolUseBlocks(toolCalls));
    }
    if (StringUtils.isNotBlank(finishReason)) {
      output.put(FIELD_FINISH_REASON, finishReason);
    }
    return serializeJson(output);
  }

  /**
   * 序列化工具调用的完整原始入参。
   *
   * @param input 工具参数映射
   * @return UTF-8 JSON 字符串
   */
  public static String serializeToolInput(Map<String, Object> input) {
    return serializeJson(input == null ? Map.of() : input);
  }

  /**
   * 将任意对象安全序列化为 JSON 文本；字符串直接返回或包装。
   *
   * @param value 待序列化对象
   * @return JSON 字符串，异常时退化为安全文本
   */
  public static String serializeJson(Object value) {
    if (value == null) {
      return "null";
    }
    try {
      return JsonUtils.toJson(value);
    } catch (RuntimeException ignored) {
      return JsonUtils.toJson(String.valueOf(value));
    }
  }

  /**
   * 生成二进制或图片工具输出块的结构化占位文本。
   *
   * @param mediaType 媒体类型，可为空
   * @param source 数据来源描述，可为空
   * @param omittedBytes 省略的字节或编码长度
   * @return 结构化占位 JSON 字符串
   */
  public static String dataBlockPlaceholder(String mediaType, String source, long omittedBytes) {
    Map<String, Object> placeholder = new LinkedHashMap<>();
    placeholder.put(FIELD_TYPE, "binary_placeholder");
    if (StringUtils.isNotBlank(mediaType)) {
      placeholder.put(FIELD_MEDIA_TYPE, mediaType);
    }
    if (StringUtils.isNotBlank(source)) {
      placeholder.put(FIELD_SOURCE, source);
    }
    if (omittedBytes > 0) {
      placeholder.put(FIELD_OMITTED_BYTES, omittedBytes);
    }
    return serializeJson(placeholder);
  }

  private static List<Map<String, Object>> serializeMessage(Msg message) {
    List<ContentBlock> blocks = message.getContent();
    if (CollectionUtils.isEmpty(blocks)) {
      return List.of(emptyMessageEntry(message.getRole()));
    }
    List<ToolResultBlock> toolResults = new ArrayList<>();
    List<ToolUseBlock> toolCalls = new ArrayList<>();
    List<Object> contentParts = new ArrayList<>();
    StringBuilder thinking = new StringBuilder();
    for (ContentBlock block : blocks) {
      collectBlock(block, contentParts, thinking, toolCalls, toolResults);
    }
    List<Map<String, Object>> entries = new ArrayList<>();
    if (hasMainMessagePayload(contentParts, toolCalls, thinking, toolResults)) {
      entries.add(buildMainMessageEntry(message.getRole(), contentParts, thinking, toolCalls));
    }
    for (ToolResultBlock result : toolResults) {
      entries.add(serializeToolResult(result));
    }
    return entries;
  }

  private static Map<String, Object> emptyMessageEntry(MsgRole role) {
    Map<String, Object> empty = new LinkedHashMap<>();
    empty.put(FIELD_ROLE, roleCode(role));
    empty.put(FIELD_CONTENT, "");
    return empty;
  }

  private static void collectBlock(
      ContentBlock block,
      List<Object> contentParts,
      StringBuilder thinking,
      List<ToolUseBlock> toolCalls,
      List<ToolResultBlock> toolResults) {
    if (block instanceof TextBlock text) {
      if (text.getText() != null) {
        contentParts.add(text.getText());
      }
    } else if (block instanceof ThinkingBlock thought) {
      appendWithSeparator(thinking, thought.getThinking());
    } else if (block instanceof ToolUseBlock call) {
      toolCalls.add(call);
    } else if (block instanceof ToolResultBlock result) {
      toolResults.add(result);
    } else if (block instanceof ImageBlock image) {
      contentParts.add(serializeBinaryBlock("image", null, image.getSource()));
    } else if (block instanceof DataBlock data) {
      contentParts.add(serializeBinaryBlock("data", data.getName(), data.getSource()));
    } else if (block != null) {
      contentParts.add(Map.of(FIELD_TYPE, block.getClass().getSimpleName()));
    }
  }

  private static boolean hasMainMessagePayload(
      List<Object> contentParts,
      List<ToolUseBlock> toolCalls,
      StringBuilder thinking,
      List<ToolResultBlock> toolResults) {
    return !contentParts.isEmpty()
        || !toolCalls.isEmpty()
        || !thinking.isEmpty()
        || toolResults.isEmpty();
  }

  private static Map<String, Object> buildMainMessageEntry(
      MsgRole role,
      List<Object> contentParts,
      StringBuilder thinking,
      List<ToolUseBlock> toolCalls) {
    Map<String, Object> main = new LinkedHashMap<>();
    main.put(FIELD_ROLE, roleCode(role));
    if (!contentParts.isEmpty()) {
      main.put(FIELD_CONTENT, collapseContentParts(contentParts));
    } else if (toolCalls.isEmpty() && thinking.isEmpty()) {
      main.put(FIELD_CONTENT, "");
    }
    if (!thinking.isEmpty()) {
      main.put(FIELD_THINKING, thinking.toString());
    }
    if (!toolCalls.isEmpty()) {
      main.put(FIELD_TOOL_CALLS, serializeToolUseBlocks(toolCalls));
    }
    return main;
  }

  private static Map<String, Object> serializeToolResult(ToolResultBlock result) {
    Map<String, Object> item = new LinkedHashMap<>();
    item.put(FIELD_ROLE, ROLE_TOOL);
    if (result.getId() != null) {
      item.put(FIELD_TOOL_CALL_ID, result.getId());
    }
    if (result.getName() != null) {
      item.put(FIELD_NAME, result.getName());
    }
    List<Object> parts = new ArrayList<>();
    if (result.getOutput() != null) {
      for (ContentBlock block : result.getOutput()) {
        if (block instanceof TextBlock text) {
          if (text.getText() != null) {
            parts.add(text.getText());
          }
        } else if (block instanceof ImageBlock image) {
          parts.add(serializeBinaryBlock("image", null, image.getSource()));
        } else if (block instanceof DataBlock data) {
          parts.add(serializeBinaryBlock("data", data.getName(), data.getSource()));
        } else if (block != null) {
          parts.add(Map.of(FIELD_TYPE, block.getClass().getSimpleName()));
        }
      }
    }
    item.put(FIELD_CONTENT, parts.isEmpty() ? "" : collapseContentParts(parts));
    return item;
  }

  private static List<Map<String, Object>> serializeToolUseBlocks(List<ToolUseBlock> calls) {
    List<Map<String, Object>> list = new ArrayList<>();
    for (ToolUseBlock call : calls) {
      Map<String, Object> item = new LinkedHashMap<>();
      if (call.getId() != null) {
        item.put("id", call.getId());
      }
      item.put(FIELD_TYPE, "function");
      Map<String, Object> function = new LinkedHashMap<>();
      function.put(FIELD_NAME, call.getName());
      function.put("arguments", call.getInput() == null ? Map.of() : call.getInput());
      item.put("function", function);
      list.add(item);
    }
    return list;
  }

  private static Map<String, Object> serializeBinaryBlock(String type, String name, Source source) {
    Map<String, Object> placeholder = new LinkedHashMap<>();
    placeholder.put(FIELD_TYPE, type + "_placeholder");
    if (StringUtils.isNotBlank(name)) {
      placeholder.put(FIELD_NAME, name);
    }
    if (source instanceof Base64Source base64) {
      placeholder.put(FIELD_SOURCE, "base64");
      if (base64.getMediaType() != null) {
        placeholder.put(FIELD_MEDIA_TYPE, base64.getMediaType());
      }
      String data = base64.getData();
      if (data != null) {
        placeholder.put(FIELD_OMITTED_BYTES, data.length());
      }
    } else if (source instanceof URLSource urlSource) {
      placeholder.put(FIELD_SOURCE, FIELD_URL);
      if (urlSource.getUrl() != null) {
        placeholder.put(FIELD_URL, urlSource.getUrl());
      }
    } else if (source != null) {
      placeholder.put(FIELD_SOURCE, source.getClass().getSimpleName());
    }
    return placeholder;
  }

  private static Map<String, Object> serializeToolSchema(ToolSchema schema) {
    Map<String, Object> item = new LinkedHashMap<>();
    item.put(FIELD_NAME, schema.getName());
    if (schema.getDescription() != null) {
      item.put("description", schema.getDescription());
    }
    if (schema.getParameters() != null) {
      item.put("parameters", schema.getParameters());
    }
    return item;
  }

  private static Object collapseContentParts(List<Object> parts) {
    boolean allStrings = true;
    for (Object part : parts) {
      if (!(part instanceof String)) {
        allStrings = false;
        break;
      }
    }
    if (allStrings) {
      StringBuilder joined = new StringBuilder();
      for (Object part : parts) {
        appendWithSeparator(joined, (String) part);
      }
      return joined.toString();
    }
    return parts;
  }

  private static void appendWithSeparator(StringBuilder buffer, String text) {
    if (StringUtils.isEmpty(text)) {
      return;
    }
    if (!buffer.isEmpty()) {
      buffer.append('\n');
    }
    buffer.append(text);
  }

  private static String roleCode(MsgRole role) {
    if (role == null) {
      return "unknown";
    }
    return role.name().toLowerCase(Locale.ROOT);
  }
}
