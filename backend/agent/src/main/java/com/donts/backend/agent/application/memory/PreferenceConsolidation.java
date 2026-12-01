package com.donts.backend.agent.application.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.MemoryReviewProcessor;
import com.donts.backend.agent.application.memory.port.PreferenceAnalyzer;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import com.donts.backend.agent.domain.memory.service.PreferenceEvidencePolicy;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/** 模型只比较可能构成偏好的直接原话；提交时重新核实证据与比较对象。 */
@Service
@RequiredArgsConstructor
public class PreferenceConsolidation implements MemoryReviewProcessor {
  /** 后台语义比较，仅调来源任务绑定的模型。 */
  private final PreferenceAnalyzer analyzer;

  /** 与在线工具共享的个人记忆。 */
  private final PreferenceReviewStore store;

  @Override
  public Runnable prepare(MemoryReviewSource source) {
    List<String> sentences = PreferenceEvidencePolicy.reviewable(source.content());
    if (sentences.isEmpty()) {
      return () -> {};
    }
    PreferenceReviewSnapshot before = store.snapshot(source.ownerId());
    List<PreferenceSuggestion> suggestions =
        analyzer.analyze(source, String.join("\n", sentences), before.active(), before.pending());
    return () -> {
      if (!suggestions.isEmpty()) {
        store.apply(source, before, suggestions);
      }
    };
  }
}
