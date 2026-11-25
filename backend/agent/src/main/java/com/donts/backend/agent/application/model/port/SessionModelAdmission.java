package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;

/** 任务准入与恢复阶段的会话模型选择校验端口。 */
public interface SessionModelAdmission {
  void initializeForSession(SessionReference session, String conversation, ModelSelection initial);

  ConversationModelSelection getForSession(SessionReference session, String conversation);

  void requireSelectionRevision(String owner, String conversation, Long expected);

  ModelView admitForSession(SessionReference session, String conversation);

  /** 重新校验已受理首轮的模型版本，不依赖当前会话选择。 */
  ModelView boundModelForSession(
      SessionReference session, String conversation, ModelSelection selection);

  ModelView existingBindingForSession(SessionReference session, String conversation);

  ModelExecutionOptions initialOptions(String owner, String conversation);
}
