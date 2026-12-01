package com.donts.backend.agent.domain.mcp.service;

import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.agent.domain.mcp.model.ExternalReceiptStatus;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Map.Entry;
import java.util.Set;

/**
 * 外部动作参数与独立回执的匹配规则。
 */
public final class McpActionPolicy {
  /**
   * 禁止由模型在普通参数中自行传入的标准化敏感字段名集合。
   */
  private static final Set<String> FORBIDDEN_NORMALIZED_KEYS =
      Set.of("password", "secret", "authorization", "apikey", "accesstoken", "refreshtoken");

  private McpActionPolicy() {}

  public static void arguments(Map<String, Object> args) {
    // 1. 先限制结构与敏感字段，避免把连接凭据作为工具参数。
    if (args == null || args.size() > 100) {
      invalid();
    }
    inspect(args, 0);
  }

  private static void inspect(Object value, int depth) {
    if (depth > 20) {
      invalid();
    }
    if (value instanceof Map<?, ?> map) {
      for (Entry<?, ?> entry : map.entrySet()) {
        String key =
            entry.getKey().toString().replace("_", "").replace("-", "").toLowerCase(Locale.ROOT);
        if (FORBIDDEN_NORMALIZED_KEYS.contains(key)) {
          invalid();
        }
        inspect(entry.getValue(), depth + 1);
      }
    } else if (value instanceof List<?> list) {
      if (list.size() > 1000) {
        invalid();
      }
      for (Object item : list) {
        inspect(item, depth + 1);
      }
    } else if (value instanceof String s && (s.indexOf('\0') >= 0 || s.length() > 16384)) {
      invalid();
    }
  }

  public static void receipt(ExternalReceipt r, String operation, String hash, String connection) {
    if (r == null
        || !operation.equals(r.operationId())
        || !hash.equals(r.inputHash())
        || !connection.equals(r.targetId())
        || r.statusEnum() == ExternalReceiptStatus.APPLIED
            && (r.result() == null
                || r.resultHash() == null
                || !r.resultHash().matches("[a-f0-9]{64}"))) {
      invalid();
    }
  }

  private static void invalid() {
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
