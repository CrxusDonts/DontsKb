package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import java.util.List;

/** 读取待比较的个人偏好，在持有账号锁、且来源仍有效的事务内提交建议。 */
public interface PreferenceReviewStore {
  PreferenceReviewSnapshot snapshot(String owner);

  void apply(
      MemoryReviewSource source,
      PreferenceReviewSnapshot before,
      List<PreferenceSuggestion> suggestions);
}
