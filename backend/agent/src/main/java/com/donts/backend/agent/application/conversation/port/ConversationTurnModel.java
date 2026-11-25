package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationTurn;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnBinding;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;

/** 处理带上下文的会话首轮。模型可直接答复，任务变更仍由会话服务核权、提交。 */
public interface ConversationTurnModel {
  ConversationTurn respond(
      SessionReference session,
      String content,
      ConversationSnapshot snapshot,
      List<WorkRefSummary> sources,
      Long expectedSelectionRevision);

  ConversationTurn respondBound(
      SessionReference session,
      String content,
      ConversationSnapshot snapshot,
      List<WorkRefSummary> sources,
      ConversationTurnBinding binding);
}
