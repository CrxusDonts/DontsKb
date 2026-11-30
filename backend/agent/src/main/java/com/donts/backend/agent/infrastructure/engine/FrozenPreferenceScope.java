package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.domain.memory.service.PreferenceRecallScope;
import com.donts.backend.agent.domain.task.model.ConversationDigest;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import java.util.Objects;
import java.util.stream.Stream;

/**
 * 仅在当前 Agent 运行中传递的同会话偏好召回提示。
 *
 * @param previousGoal 领取时已冻结的最近任务目标，可为空
 */
record FrozenPreferenceScope(String previousGoal) {
  static FrozenPreferenceScope from(HistoryWindow history) {
    if (history == null) {
      return new FrozenPreferenceScope(null);
    }
    Stream<String> recent =
        history.exchanges().reversed().stream().map(ConversationExchange::question);
    Stream<String> recap = history.recap().reversed().stream().map(ConversationDigest::goalExcerpt);
    String goal =
        Stream.concat(recent, recap)
            .filter(Objects::nonNull)
            .filter(text -> !PreferenceRecallScope.isContinuation(text))
            .findFirst()
            .orElse(null);
    return new FrozenPreferenceScope(goal);
  }
}
