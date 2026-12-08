package com.donts.backend.agent.application.systemtools;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;

/** 4 个领域系统工具与领域执行器共用的参数解码、审批路由与权威回执构造辅助类。 */
public final class SystemActionToolSupport {
  /** 参数错误提示前缀。 */
  private static final String FIELD_PREFIX = "字段 ";

  private SystemActionToolSupport() {}

  /**
   * 统一路由系统写操作：
   *
   * <ul>
   *   <li>高敏对外操作（{@code requiresExplicitApproval == true}）在任何模式下均强制挂起等待人工确认；
   *   <li>普通可逆写操作在 Bypass 模式下原子自动批准执行并返回回执，在默认模式下挂起提案。
   * </ul>
   */
  public static ToolOutcome<Object> submitWrite(
      ApprovalService approvals, ToolCall call, SystemActionPayload payload) {
    if (payload == null || payload.detail() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<WorkRef> refs =
        payload.detail().targetRef() == null ? List.of() : List.of(payload.detail().targetRef());
    boolean canBypass = call.isBypass() && !payload.detail().requiresExplicitApproval();
    if (canBypass) {
      OperationReceipt receipt =
          approvals.createAutoApprovedSystemAction(call.lease(), call.callId(), payload);
      Map<String, Object> result = new LinkedHashMap<>();
      result.put("status", "applied");
      result.put("autoApproved", true);
      result.put("domain", payload.detail().domain());
      result.put("action", payload.detail().action());
      result.put("receipt", receipt);
      return new ToolOutcome.Succeeded<>(
          result,
          payload.detail().title() + "（已自动执行）",
          refs,
          Map.of("autoApproved", true, "operationId", receipt.operationId()));
    }
    ProposalSummary proposal = approvals.prepareSystemAction(call.lease(), call.callId(), payload);
    return new ToolOutcome.AwaitingDecision<>(
        call.callId(), proposal.id(), proposal.kind(), proposal.summary());
  }

  /** 为已执行的系统操作构造统一权威回执。 */
  public static OperationReceipt receipt(
      String targetId, String proposalId, long revision, Object resultPayload) {
    String safeTarget = StringUtils.isBlank(targetId) ? proposalId : targetId.strip();
    String json = resultPayload == null ? "{}" : JsonUtils.toJson(resultPayload);
    return OperationReceipt.builder()
        .action(ProposalKind.SYSTEM_ACTION.getCode())
        .targetId(safeTarget)
        .operationId(proposalId)
        .revision(Math.max(0L, revision))
        .resultHash(ContentDigests.sha256(json))
        .changedBlockIds(List.of())
        .build();
  }

  public static String reqString(Map<String, Object> args, String key) {
    String value = optString(args, key);
    if (value == null) {
      throw new IllegalArgumentException("缺少必填字段 " + key);
    }
    return value;
  }

  public static String optString(Map<String, Object> args, String key) {
    if (args == null) {
      return null;
    }
    Object raw = args.get(key);
    if (raw == null) {
      return null;
    }
    if (raw instanceof String text) {
      return text.isBlank() ? null : text.strip();
    }
    throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为字符串");
  }

  public static String optRawString(Map<String, Object> args, String key) {
    if (args == null) {
      return null;
    }
    Object raw = args.get(key);
    if (raw == null) {
      return null;
    }
    if (raw instanceof String text) {
      return text;
    }
    throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为字符串");
  }

  public static Integer optInt(Map<String, Object> args, String key) {
    if (args == null) {
      return null;
    }
    Object raw = args.get(key);
    if (raw == null) {
      return null;
    }
    if (raw instanceof Number number) {
      return number.intValue();
    }
    throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为整数");
  }

  public static Long optLong(Map<String, Object> args, String key) {
    if (args == null) {
      return null;
    }
    Object raw = args.get(key);
    if (raw == null) {
      return null;
    }
    if (raw instanceof Number number) {
      return number.longValue();
    }
    throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为整数");
  }

  public static Boolean optBool(Map<String, Object> args, String key) {
    if (args == null) {
      return null;
    }
    Object raw = args.get(key);
    if (raw == null) {
      return null;
    }
    if (raw instanceof Boolean flag) {
      return flag;
    }
    throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为布尔值");
  }

  public static List<String> optStringList(Map<String, Object> args, String key) {
    if (args == null || !args.containsKey(key) || args.get(key) == null) {
      return null;
    }
    Object raw = args.get(key);
    if (!(raw instanceof List<?> list)) {
      throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为字符串数组");
    }
    List<String> values = new ArrayList<>(list.size());
    for (Object item : list) {
      if (!(item instanceof String text) || text.isBlank()) {
        throw new IllegalArgumentException(FIELD_PREFIX + key + " 数组元素必须为非空字符串");
      }
      values.add(text.strip());
    }
    return List.copyOf(values);
  }

  public static Instant optInstant(Map<String, Object> args, String key) {
    String raw = optString(args, key);
    if (raw == null) {
      return null;
    }
    try {
      return Instant.parse(raw);
    } catch (DateTimeParseException error) {
      throw new IllegalArgumentException(FIELD_PREFIX + key + " 必须为有效 ISO-8601 时间戳");
    }
  }

  /** 仅当值非空时写入参数映射表。 */
  public static void putIfNonNull(Map<String, Object> target, String key, Object value) {
    if (value != null) {
      target.put(key, value);
    }
  }

  public static String excerpt(String text, int maxChars) {
    if (StringUtils.isBlank(text)) {
      return "";
    }
    String clean = text.strip();
    return clean.length() <= maxChars ? clean : clean.substring(0, maxChars) + "…";
  }
}
