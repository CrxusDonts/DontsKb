package com.donts.backend.agent.application.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.MemoryReviewProcessor;
import com.donts.backend.agent.application.memory.port.PreferenceAnalyzer;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import com.donts.backend.agent.domain.memory.service.PreferenceTextSanitizer;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/** 仅做纯结构清理（去引用块/代码块/凭据行）后交由后台模型纯语义判断是否形成、印证、更正或撤回长期偏好。 */
@Service
@RequiredArgsConstructor
public class PreferenceConsolidation implements MemoryReviewProcessor {
  /** 后台语义比较，仅调来源任务绑定的模型。 */
  private final PreferenceAnalyzer analyzer;

  /** 与在线工具共享的个人记忆。 */
  private final PreferenceReviewStore store;

  @Override
  public Runnable prepare(MemoryReviewSource source) {
    String cleaned = PreferenceTextSanitizer.forReview(source.content());
    if (cleaned.isEmpty()) {
      return () -> {};
    }
    PreferenceReviewSnapshot before = store.snapshot(source.ownerId());
    List<PreferenceSuggestion> suggestions =
        analyzer.analyze(source, cleaned, before.active(), before.pending());
    return () -> {
      if (!suggestions.isEmpty()) {
        store.apply(source, before, suggestions);
      }
    };
  }
}
