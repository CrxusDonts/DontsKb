package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.memory.dto.*;
import java.util.List;

/** 分析一个已核验的用户来源；空列表只表示成功且没有建议。 */
public interface PreferenceAnalyzer {
  List<PreferenceSuggestion> analyze(
      MemoryReviewSource source,
      String evidenceText,
      List<PreferenceCandidate> active,
      List<PendingPreferenceCandidate> pending);
}
