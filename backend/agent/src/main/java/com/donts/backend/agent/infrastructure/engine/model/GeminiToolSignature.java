package com.donts.backend.agent.infrastructure.engine.model;

import io.agentscope.core.message.ToolUseBlock;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;

/** SDK 在流中返回签名字节，会话恢复后同一签名以 Base64 字符串出现。 */
final class GeminiToolSignature {
  private GeminiToolSignature() {}

  static boolean present(ToolUseBlock call) {
    return call.getMetadata() != null
        && call.getMetadata().containsKey(ToolUseBlock.METADATA_THOUGHT_SIGNATURE);
  }

  static Map<String, String> identity(ToolUseBlock call) {
    Object value = call.getMetadata().get(ToolUseBlock.METADATA_THOUGHT_SIGNATURE);
    String signature =
        value instanceof byte[] bytes
            ? Base64.getEncoder().encodeToString(bytes)
            : value instanceof String encoded ? encoded : null;
    return StringUtils.isBlank(signature) ? null : Map.of("geminiThoughtSignature", signature);
  }

  static ToolUseBlock strip(ToolUseBlock call) {
    Map<String, Object> metadata = new HashMap<>(call.getMetadata());
    metadata.remove(ToolUseBlock.METADATA_THOUGHT_SIGNATURE);
    return ToolUseBlock.builder()
        .id(call.getId())
        .name(call.getName())
        .input(call.getInput())
        .content(call.getContent())
        .state(call.getState())
        .metadata(metadata)
        .build();
  }
}
