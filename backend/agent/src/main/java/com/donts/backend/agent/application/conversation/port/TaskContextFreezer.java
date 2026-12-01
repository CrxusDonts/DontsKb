package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.List;

/** 任务启动与恢复时的历史及工作集冻结端口。 */
public interface TaskContextFreezer {
  HistoryWindow freezeHistory(String owner, String conversation, List<TaskView> tasks);

  FrozenConversationContext freezeForTask(
      String owner, String conversation, String task, long goalRevision, HistoryWindow history);
}
