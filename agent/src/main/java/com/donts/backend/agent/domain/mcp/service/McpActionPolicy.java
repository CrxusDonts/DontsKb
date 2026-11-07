package com.donts.backend.agent.domain.mcp.service;

import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Map.Entry;
import java.util.Set;

/**
 * 外部动作参数与独立权威回执的绑定规则。
 */
public final class McpActionPolicy {
  private McpActionPolicy() {}

  public static void arguments(Map<String, Object> args) {
    // 1. 先限制结构与敏感字段，模型不得自行提供服务端操作键或连接凭据。
    if (args == null || args.size() > 100) {
      invalid();
    }
    inspect(args, 0);

    // 2. 写操作必须明确资源和非负整数基准版本，后续审批绑定完整输入。
    Object resource = args.get("resourceId");
    Object revision = args.get("baseRevision");
    if (!(resource instanceof String s)
        || s.isBlank()
        || s.length() > 200
        || !(revision instanceof Number n)
        || n.longValue() < 0
        || n.doubleValue() != n.longValue()) {
      invalid();
    }
  }

  private static void inspect(Object value, int depth) {
    if (depth > 20) {
      invalid();
    }
    if (value instanceof Map<?, ?> map) {
      for (Entry<?, ?> entry : map.entrySet()) {
        String key =
            entry.getKey().toString().replace("_", "").replace("-", "").toLowerCase(Locale.ROOT);
        if (Set.of(
                "operationid",
                "inputhash",
                "password",
                "secret",
                "authorization",
                "apikey",
                "accesstoken",
                "refreshtoken")
            .contains(key)) {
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

  public static void receipt(
      ExternalReceipt r, String operation, String hash, String resource, long base) {
    // 1. 回执必须绑定服务端操作身份与原始输入摘要，未知状态不能视为成功。
    if (r == null
        || !operation.equals(r.operationId())
        || !hash.equals(r.inputHash())
        || r.status() == null
        || !Set.of("applied", "rejected", "pending", "not_found").contains(r.status())) {
      invalid();
    }

    // 2. applied 还需证明目标、结果版本与摘要；其他状态保持未应用语义。
    if ("applied".equals(r.status())
        && (!resource.equals(r.targetId())
            || r.revision() == null
            || r.revision() < base
            || r.resultHash() == null
            || !r.resultHash().matches("[a-f0-9]{64}"))) {
      invalid();
    }
  }

  private static void invalid() {
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
