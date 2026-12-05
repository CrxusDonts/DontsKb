package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.DelegatedAssignment;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.apache.commons.lang3.StringUtils;

/** 派生子任务持久化的入参规范化、终态校验、幂等重放与文本裁剪协作者。 */
final class DelegatedTaskSupport {
  /** 尚在执行的分工状态编码。 */
  static final String RUNNING = "running";

  /** 成功完成的分工状态编码。 */
  static final String SUCCEEDED = "succeeded";

  /** 执行失败的分工状态编码。 */
  static final String FAILED = "failed";

  /** 被用户或父任务取消的分工状态编码。 */
  static final String CANCELLED = "cancelled";

  /** 允许通过终态接口提交的状态集合。 */
  private static final Set<String> TERMINAL_STATUSES = Set.of(SUCCEEDED, FAILED, CANCELLED);

  private DelegatedTaskSupport() {}

  static DelegatedTaskRow newRunningRow(
      RunLease lease,
      String fingerprint,
      DelegatedAssignment item,
      int maxIterations,
      Instant startedAt) {
    return DelegatedTaskRow.builder()
        .id(UUID.randomUUID().toString())
        .parentTaskId(lease.taskId())
        .ownerId(lease.ownerId())
        .goalRevision(lease.goalRevision())
        .runId(lease.runId())
        .fingerprint(fingerprint)
        .goal(item.goal())
        .role(item.role())
        .contextText(item.context())
        .status(RUNNING)
        .summary(null)
        .currentActivity(null)
        .iterationCount(0)
        .maxIterations(maxIterations)
        .toolCallCount(0)
        .traceVersion(0)
        .errorCode(null)
        .errorMessage(null)
        .errorDiagnostic(null)
        .truncated(false)
        .fullResultRef(null)
        .fullResultChars(null)
        .startedAt(startedAt)
        .finishedAt(null)
        .durationMs(null)
        .build();
  }

  static DelegatedTaskBatch replayBatch(
      String fingerprint, DelegationCall call, List<DelegatedTaskRow> current) {
    if (!fingerprint.equals(call.fingerprint())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    Map<String, DelegatedTaskView> children = new HashMap<>();
    for (DelegatedTaskRow row : current) {
      children.put(row.id(), row.view());
    }
    List<String> ids = List.of(JsonUtils.fromJson(call.childIds(), String[].class));
    return new DelegatedTaskBatch(ids.stream().map(children::get).toList(), false);
  }

  static DelegatedTaskOutcome validateOutcome(String id, DelegatedTaskOutcome outcome) {
    if (id == null
        || id.length() != 36
        || outcome == null
        || outcome.status() == null
        || !TERMINAL_STATUSES.contains(outcome.status())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String text =
        StringUtils.isBlank(outcome.summary()) ? null : validatedText(outcome.summary(), 4000);
    String fullResultRef =
        StringUtils.isBlank(outcome.fullResultRef())
            ? null
            : UuidStrings.require(outcome.fullResultRef());
    return DelegatedTaskOutcome.builder()
        .status(outcome.status())
        .summary(text)
        .errorCode(optionalTrimmed(outcome.errorCode(), 48))
        .errorMessage(optionalTrimmed(outcome.errorMessage(), 500))
        .errorDiagnostic(optionalTrimmed(outcome.errorDiagnostic(), 500))
        .truncated(outcome.truncated())
        .fullResultRef(fullResultRef)
        .fullResultChars(outcome.fullResultChars())
        .durationMs(outcome.durationMs())
        .build();
  }

  static DelegatedAssignment normalizeAssignment(DelegatedAssignment assignment) {
    if (assignment == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String goal = validatedText(assignment.goal(), 2000);
    if (goal.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String rawContext = assignment.context();
    String context = StringUtils.isBlank(rawContext) ? null : validatedText(rawContext, 12000);
    String rawRole = assignment.role();
    String role = StringUtils.isBlank(rawRole) ? null : validatedText(rawRole, 40);
    return new DelegatedAssignment(goal, context, role);
  }

  static Integer resolveDurationMs(Long explicit, Instant startedAt, Instant finishedAt) {
    if (explicit != null && explicit >= 0) {
      return toBoundedInt(explicit);
    }
    if (startedAt == null || finishedAt == null) {
      return null;
    }
    long millis = Math.max(0L, Duration.between(startedAt, finishedAt).toMillis());
    return toBoundedInt(millis);
  }

  static Integer toBoundedInt(Long value) {
    if (value == null || value < 0) {
      return null;
    }
    return value > Integer.MAX_VALUE ? Integer.MAX_VALUE : value.intValue();
  }

  static String resolveErrorTitle(String errorCode, String status) {
    if (errorCode != null) {
      for (DelegatedErrorCode code : DelegatedErrorCode.values()) {
        if (code.getCode().equals(errorCode)) {
          return code.getDesc();
        }
      }
    }
    return CANCELLED.equals(status) ? "已取消" : "执行失败";
  }

  static String validatedText(String value, int max) {
    if (value == null
        || value.codePointCount(0, value.length()) > max
        || value
            .codePoints()
            .anyMatch(
                point ->
                    point == 0
                        || (point >= Character.MIN_SURROGATE
                            && point <= Character.MAX_SURROGATE))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.strip();
  }

  static String optionalTrimmed(String value, int maxCodePoints) {
    if (StringUtils.isBlank(value)) {
      return null;
    }
    String clean = value.replace("\u0000", "").strip();
    return clean.isEmpty() ? null : clipText(clean, maxCodePoints);
  }

  static String optionalClipped(String value, int maxCodePoints) {
    if (StringUtils.isEmpty(value)) {
      return null;
    }
    String clean = value.replace("\u0000", "");
    return StringUtils.isBlank(clean) ? null : clipText(clean, maxCodePoints);
  }

  static String clipText(String value, int maxCodePoints) {
    if (value.codePointCount(0, value.length()) <= maxCodePoints) {
      return value;
    }
    return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
  }
}
