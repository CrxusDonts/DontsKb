package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.dto.ModelToolCall;
import com.donts.backend.agent.application.content.port.ModelToolCallStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.HexFormat;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 在解析可失效引用之前冻结工具名及原始输入的稳定指纹。 */
@Component
@RequiredArgsConstructor
public class ModelToolCalls {
  /** 调用指纹存储。 */
  private final ModelToolCallStore store;

  /** 当前任务与租约围栏。 */
  private final TaskFence fence;

  /** 在围栏内登记工具调用的稳定输入指纹，防止重放篡改参数。 */
  public void claim(RunLease lease, String call, String tool, Object input) {
    // 1. 校验调用标识与序列化载荷上限，计算规范 JSON 的 SHA-256 指纹。
    if (call == null || call.isBlank() || call.length() > 200 || tool == null || tool.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String canonical = JsonUtils.toCanonicalJson(input);
    if (canonical.getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    ModelToolCall expected = new ModelToolCall(tool, hash(canonical));
    // 2. 在任务租约围栏内原子写入并回查，确保相同 callId 只能对应同一份工具名与入参指纹。
    fence.fenced(
        lease,
        () -> {
          store.insert(lease, call, expected);
          ModelToolCall actual =
              store
                  .find(lease, call)
                  .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
          if (!expected.equals(actual)) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          return true;
        });
  }

  private static String hash(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}
