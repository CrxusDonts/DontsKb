package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.event.ConfirmResult;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.ToolUseBlock;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/**
 * 仅从服务端 ApprovalResumption 产生的框架确认消息提取的恢复上下文。
 * @param calls calls 的值
 */
record TrustedAskResumption(Map<String, String> calls) {
  static TrustedAskResumption from(List<Msg> input) {
    Map<String, String> calls = new HashMap<>();
    for (Msg msg : input) {
      if (msg.getMetadata() == null) {
        continue;
      }
      Object values = msg.getMetadata().get(Msg.METADATA_CONFIRM_RESULTS);
      if (values instanceof List<?> results) {
        for (Object value : results) {
          if (value instanceof ConfirmResult result && result.isConfirmed()) {
            ToolUseBlock call = result.getToolCall();
            calls.put(call.getId(), call.getName() + ":" + hash(call));
          }
        }
      }
    }
    return new TrustedAskResumption(calls);
  }

  synchronized boolean consume(ToolUseBlock call) {
    String expected = call.getName() + ":" + hash(call);
    return calls.remove(call.getId(), expected);
  }

  static String hash(ToolUseBlock call) {
    String canonical = JsonUtils.toCanonicalJson(call.getInput());
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256")
                  .digest(canonical.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}
