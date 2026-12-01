package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;

/** 任务准入与恢复阶段的会话模型选择校验端口。 */
public interface SessionModelAdmission {
  void initializeForSession(SessionReference session, String conversation, ModelSelection initial);

  void initializeForkForSession(
      SessionReference session, String destination, ConversationModelSelection sourceSelection);

  ConversationModelSelection getForSession(SessionReference session, String conversation);

  void requireSelectionRevision(String owner, String conversation, Long expected);

  ModelView admitForSession(SessionReference session, String conversation);

  ModelView existingBindingForSession(SessionReference session, String conversation);

  ModelExecutionOptions initialOptions(String owner, String conversation);
}
