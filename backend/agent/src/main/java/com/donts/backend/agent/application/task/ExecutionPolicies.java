package com.donts.backend.agent.application.task;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
public class ExecutionPolicies implements ExecutionPolicyAccess {
  /** BETWEEN_SUFFIX 的可信配置或持久化入口。 */
  private static final String BETWEEN_SUFFIX = " 之间";

  /** store 的可信配置或持久化入口。 */
  private final ExecutionPolicyStore store;

  /** deployment 的可信配置或持久化入口。 */
  private final ExecutionPolicyBounds deployment;

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public ExecutionSettingsView get(String owner) {
    ExecutionLimits requested = store.requested(owner).orElseGet(ExecutionLimits::defaults);
    return view(store.revision(owner), requested);
  }

  @Transactional
  public ExecutionSettingsView save(String owner, ExecutionSettingsCommand command) {
    if (command == null
        || command.baseRevision() == null
        || command.baseRevision() < 0
        || command.requested() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String operation = UuidStrings.require(command.operationId());
    String request = JsonUtils.toCanonicalJson(command);
    long revision = store.lock(owner);
    Optional<ExecutionSettingsReceipt> previous = store.operation(owner, operation);
    if (previous.isPresent()) {
      if (!previous.get().request().equals(request)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().result();
    }
    if (revision != command.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ExecutionLimits bounds = deployment.limits();
    ExecutionSettingsValues values = command.requested();
    Map<String, String> errors = new LinkedHashMap<>();
    if (values.activeMillis() < 60_000 || values.activeMillis() > bounds.activeMillis()) {
      errors.put("activeMillis", "需在 60000 至 " + bounds.activeMillis() + " 毫秒之间");
    }
    if (values.modelRequests() < 1 || values.modelRequests() > bounds.modelRequests()) {
      errors.put("modelRequests", "需在 1 至 " + bounds.modelRequests() + BETWEEN_SUFFIX);
    }
    if (values.toolCalls() < 1 || values.toolCalls() > bounds.toolCalls()) {
      errors.put("toolCalls", "需在 1 至 " + bounds.toolCalls() + BETWEEN_SUFFIX);
    }
    if (values.outputTokens() < 16_384 || values.outputTokens() > bounds.outputTokens()) {
      errors.put("outputTokens", "需在 16384 至 " + bounds.outputTokens() + BETWEEN_SUFFIX);
    }
    if (!errors.isEmpty()) {
      throw new ExecutionSettingsValidationException(errors);
    }
    ExecutionLimits requested = values.limits();
    store.save(owner, revision, requested);
    ExecutionSettingsView result = view(revision + 1, requested);
    store.record(owner, operation, new ExecutionSettingsReceipt(request, result));
    return result;
  }

  private ExecutionSettingsView view(long revision, ExecutionLimits requested) {
    ExecutionLimits bounds = deployment.limits();
    return new ExecutionSettingsView(
        revision,
        ExecutionSettingsValues.from(requested),
        ExecutionSettingsValues.from(requested.boundedBy(bounds)),
        ExecutionSettingsValues.from(bounds),
        limitedFields(requested, bounds));
  }

  private List<String> limitedFields(ExecutionLimits requested, ExecutionLimits bounds) {
    ArrayList<String> fields = new ArrayList<>();
    if (requested.activeMillis() > bounds.activeMillis()) {
      fields.add("activeMillis");
    }
    if (requested.modelRequests() > bounds.modelRequests()) {
      fields.add("modelRequests");
    }
    if (requested.toolCalls() > bounds.toolCalls()) {
      fields.add("toolCalls");
    }
    if (requested.outputTokens() > bounds.outputTokens()) {
      fields.add("outputTokens");
    }
    return List.copyOf(fields);
  }

  public Optional<ExecutionPolicySnapshot> find(String owner, String task, int epoch) {
    return store.find(owner, task, epoch);
  }

  /** 冻结本轮受理时的模型选项；后续请求独立绑定。 */
  public ExecutionPolicySnapshot forNewEpoch(
      String owner, String task, int epoch, ModelView binding, ModelExecutionOptions options) {
    ExecutionLimits requested = store.requested(owner).orElseGet(ExecutionLimits::defaults);
    ExecutionLimits effective = requested.boundedBy(deployment.limits());
    ExecutionPolicySnapshot snapshot =
        ExecutionPolicySnapshot.builder()
            .ownerId(owner)
            .taskId(task)
            .budgetEpoch(epoch)
            .limits(effective)
            .modelId(binding.id())
            .modelVersion(binding.version())
            .initialOptions(options)
            .limitedFields(limitedFields(requested, deployment.limits()))
            .build();
    store.insert(snapshot);
    return snapshot;
  }
}
