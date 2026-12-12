package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.execution.dto.ExecutionErrorCode;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;

/**
 * 由原生工具显式声明失败。模型读取诊断正文，执行时间线只消费框架传递的元数据。
 * 自由文本、文件内容及错误描述都不能用来推断工具终态。
 */
@RequiredArgsConstructor
public enum NativeToolFailure {
  /** 本次操作失败。 */
  ERROR("error"),

  /** 工具要求调用方修正输入。 */
  NEEDS_CORRECTION(ExecutionItemStatus.NEEDS_CORRECTION.getCode());

  /** 由原生工具写入的诊断状态。 */
  private static final String STATUS_KEY = "dontskb.failureStatus";

  /** 由原生工具写入的错误码。 */
  private static final String CODE_KEY = "dontskb.errorCode";

  /** 只允许稳定机器码进入执行记录。 */
  private static final Pattern CODE = Pattern.compile("[a-z][a-z0-9_]{0,63}");

  /** 模型可见的状态名。 */
  private final String status;

  public ToolResultBlock result(String callId, String name, String code, String message) {
    return result(callId, name, code, message, Map.of());
  }

  public ToolResultBlock result(
      String callId, String name, String code, String message, Map<String, Object> details) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("status", status);
    body.put("code", code);
    body.put("message", message);
    body.putAll(details);
    TextBlock text = TextBlock.builder().text(JsonUtils.toJson(body)).build();
    return ToolResultBlock.of(text, Map.of(STATUS_KEY, status, CODE_KEY, code))
        .withState(ToolResultState.ERROR)
        .withIdAndName(callId, name);
  }

  public static ExecutionItemStatus traceStatus(Map<String, Object> metadata) {
    return metadata != null && NEEDS_CORRECTION.status.equals(metadata.get(STATUS_KEY))
        ? ExecutionItemStatus.NEEDS_CORRECTION
        : ExecutionItemStatus.FAILED;
  }

  public static String traceCode(Map<String, Object> metadata) {
    if (metadata != null
        && metadata.get(CODE_KEY) instanceof String code
        && CODE.matcher(code).matches()) {
      return code;
    }
    return ExecutionErrorCode.TOOL_RETURNED_ERROR.getCode();
  }
}
