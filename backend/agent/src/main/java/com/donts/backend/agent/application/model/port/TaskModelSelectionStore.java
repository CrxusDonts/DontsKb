package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.*;
import java.util.Optional;

/** 会话选择和幂等回执的持久化边界。 */
public interface TaskModelSelectionStore {
  boolean lock(String owner, String conversation);

  Optional<ConversationModelSelection> current(String owner, String conversation);

  /** 仅返回来源消息之后、本任务实际请求所绑定且仍由当前会话选择的模型。 */
  Optional<ModelSelection> usedSelection(
      String owner, String conversation, String task, String message);

  Optional<ModelSelectionReceipt> operation(String owner, String conversation, String operation);

  void save(String owner, String conversation, ConversationModelSelection selection);

  Optional<ModelRequestBinding> binding(String requestId);

  void insertBinding(ModelRequestBinding binding);

  void setInFlight(String owner, String task, String request, String value);

  boolean clearInFlight(String owner, String task, String request);

  boolean hasPrivateContext(
      String owner, String conversation, String kind, String hash, String version);

  void rememberPrivateContext(
      String owner, String conversation, String kind, String hash, String version);

  void record(String owner, String conversation, String operation, ModelSelectionReceipt receipt);

  /** 读取当前会话已持久化的思考强度覆盖（null 表示跟随模型默认）。 */
  default String reasoningEffort(String owner, String conversation) {
    return null;
  }

  /** 在会话行锁事务内清零不兼容的会话思考强度覆盖并追加 reasoning_effort_changed 事件。 */
  default void clearReasoningEffort(String owner, String conversation) {}
}
