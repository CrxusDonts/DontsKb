package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.Optional;

/** 任务准入与恢复阶段的会话模型选择校验端口。 */
public interface SessionModelAdmission {
  void initializeForSession(SessionReference session, String conversation, ModelSelection initial);

  default void initializeForSession(
      SessionReference session,
      String conversation,
      ModelSelection initial,
      String initialReasoningEffort) {
    initializeForSession(session, conversation, initial);
  }

  void initializeForkForSession(
      SessionReference session, String destination, ConversationModelSelection sourceSelection);

  ConversationModelSelection getForSession(SessionReference session, String conversation);

  void requireSelectionRevision(String owner, String conversation, Long expected);

  ModelView admitForSession(SessionReference session, String conversation);

  ModelView existingBindingForSession(SessionReference session, String conversation);

  ModelExecutionOptions initialOptions(String owner, String conversation);

  /**
   * 只读查询当前会话生效的模型配置（优先会话显式选择，未选择时回退账号可用默认模型）。
   *
   * @param owner 可信账号标识
   * @param conversation 会话标识
   * @return 生效模型配置视图，缺失时返回空
   */
  default Optional<ModelProfileView> effectiveProfile(String owner, String conversation) {
    return Optional.empty();
  }
}
