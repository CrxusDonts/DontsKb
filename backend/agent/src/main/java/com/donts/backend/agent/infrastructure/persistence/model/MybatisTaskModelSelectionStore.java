package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** PostgreSQL 会话模型选择存储。 */
@Repository
@RequiredArgsConstructor
public class MybatisTaskModelSelectionStore implements TaskModelSelectionStore {
  /** 选择与回执的 SQL 入口。 */
  private final TaskModelSelectionMapper mapper;

  public boolean lock(String owner, String conversation) {
    return mapper.lock(owner, conversation) != null;
  }

  public Optional<ConversationModelSelection> current(String owner, String conversation) {
    String json = mapper.current(owner, conversation);
    if (json == null) {
      return Optional.empty();
    }
    try {
      return Optional.of(JsonUtils.fromJson(json, ConversationModelSelection.class));
    } catch (RuntimeException invalidSelection) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
  }

  @Override
  public Optional<ModelSelection> usedSelection(
      String owner, String conversation, String task, String message) {
    String json = mapper.usedSelection(owner, conversation, task, message);
    return json == null
        ? Optional.empty()
        : Optional.of(JsonUtils.fromJson(json, ModelSelection.class));
  }

  public Optional<ModelSelectionReceipt> operation(
      String owner, String conversation, String operation) {
    String json = mapper.operation(owner, conversation, operation);
    return json == null
        ? Optional.empty()
        : Optional.of(JsonUtils.fromJson(json, ModelSelectionReceipt.class));
  }

  public void save(String owner, String conversation, ConversationModelSelection value) {
    if (mapper.save(owner, conversation, value.revision(), JsonUtils.toJson(value.selection()))
        != 1) {
      throw new IllegalStateException("Conversation selection owner mismatch");
    }
  }

  public void record(
      String owner, String conversation, String operation, ModelSelectionReceipt receipt) {
    mapper.record(owner, conversation, operation, JsonUtils.toJson(receipt));
  }

  public Optional<ModelRequestBinding> binding(String requestId) {
    String json = mapper.binding(requestId);
    return json == null
        ? Optional.empty()
        : Optional.of(JsonUtils.fromJson(json, ModelRequestBinding.class));
  }

  public void insertBinding(ModelRequestBinding binding) {
    mapper.insertBinding(
        binding.requestId(),
        binding.ownerId(),
        binding.taskId(),
        binding.runId(),
        binding.selectionRevision(),
        JsonUtils.toJson(binding));
  }

  public boolean hasPrivateContext(
      String owner, String conversation, String kind, String hash, String version) {
    return mapper.hasPrivateContext(owner, conversation, kind, hash, version);
  }

  public void rememberPrivateContext(
      String owner, String conversation, String kind, String hash, String version) {
    mapper.rememberPrivateContext(owner, conversation, kind, hash, version);
  }

  public void setInFlight(String owner, String task, String request, String value) {
    if (mapper.setInFlight(owner, task, value) != 1) {
      throw new IllegalStateException("Model task is not running");
    }
  }

  public boolean clearInFlight(String owner, String task, String request) {
    return mapper.clearInFlight(owner, task, request) == 1;
  }
}
