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
   * 外部工具目录声明外部动作协议的扩展字段键。
   */
  public static final String ACTION_EXTENSION_KEY = "x-dontskb-action";

  /**
   * 外部动作参数与回执协议中的操作身份字段。
   */
  public static final String FIELD_OPERATION_ID = "operationId";

  /**
   * 外部动作参数与回执协议中的输入摘要字段。
   */
  public static final String FIELD_INPUT_HASH = "inputHash";

  /**
   * 外部动作写入目标的资源标识字段。
   */
  public static final String FIELD_RESOURCE_ID = "resourceId";

  /**
   * 外部动作写入目标的基准版本字段。
   */
  public static final String FIELD_BASE_REVISION = "baseRevision";

  /**
   * 禁止由模型在普通参数中自行传入的标准化敏感字段名集合。
   */
  private static final Set<String> FORBIDDEN_NORMALIZED_KEYS =
      Set.of(
          "operationid",
          "inputhash",
          "password",
          "secret",
          "authorization",
          "apikey",
          "accesstoken",
          "refreshtoken");

  private McpActionPolicy() {}

  public static void arguments(Map<String, Object> args) {
    // 1. 先限制结构与敏感字段，模型不得自行提供服务端操作键或连接凭据。
    if (args == null || args.size() > 100) {
      invalid();
    }
    inspect(args, 0);

    // 2. 写操作必须明确资源和非负整数基准版本，后续审批绑定完整输入。
    Object resource = args.get(FIELD_RESOURCE_ID);
    Object revision = args.get(FIELD_BASE_REVISION);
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

  public static void receipt(
      ExternalReceipt r, String operation, String hash, String resource, long base) {
    // 1. 回执必须绑定服务端操作身份与原始输入摘要，未知状态不能视为成功。
    if (r == null
        || !operation.equals(r.operationId())
        || !hash.equals(r.inputHash())
        || r.status() == null) {
      invalid();
    }
    ExternalReceiptStatus status = r.statusEnum();

    // 2. applied 还需证明目标、结果版本与摘要；其他状态保持未应用语义。
    if (status == ExternalReceiptStatus.APPLIED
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
