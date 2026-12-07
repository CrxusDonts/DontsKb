package com.donts.backend.agent.application.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.MemoryReviewProcessor;
import com.donts.backend.agent.application.memory.port.PersonalMemorySemanticGuard;
import com.donts.backend.agent.application.memory.port.PreferenceAnalyzer;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import com.donts.backend.agent.domain.memory.service.PreferenceTextSanitizer;
import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/** 仅做纯结构清理（去引用块/代码块/凭据行）后交由后台模型纯语义判断是否形成、印证、更正或撤回长期偏好。 */
@Service
public class PreferenceConsolidation implements MemoryReviewProcessor {
  /** 后台语义比较，仅调来源任务绑定的模型。 */
  private final PreferenceAnalyzer analyzer;

  /** 与在线工具共享的个人记忆。 */
  private final PreferenceReviewStore store;

  /** 可选写时语义去重门控，在提交事务外拦截与既有生效记忆语义重复的新增/观察建议。 */
  private final PersonalMemorySemanticGuard semanticGuard;

  /** Spring 自动装配构造器。 */
  @Autowired
  public PreferenceConsolidation(
      PreferenceAnalyzer analyzer,
      PreferenceReviewStore store,
      ObjectProvider<PersonalMemorySemanticGuard> semanticGuardProvider) {
    this(
        analyzer,
        store,
        semanticGuardProvider == null ? null : semanticGuardProvider.getIfAvailable());
  }

  /** 兼容二参数构造器（不启用写时语义去重门控）。 */
  public PreferenceConsolidation(PreferenceAnalyzer analyzer, PreferenceReviewStore store) {
    this(analyzer, store, (PersonalMemorySemanticGuard) null);
  }

  PreferenceConsolidation(
      PreferenceAnalyzer analyzer,
      PreferenceReviewStore store,
      PersonalMemorySemanticGuard semanticGuard) {
    this.analyzer = analyzer;
    this.store = store;
    this.semanticGuard = semanticGuard;
  }

  @Override
  public Runnable prepare(MemoryReviewSource source) {
    String cleaned = PreferenceTextSanitizer.forReview(source.content());
    if (cleaned.isEmpty()) {
      return () -> {};
    }
    PreferenceReviewSnapshot before = store.snapshot(source.ownerId());
    List<PreferenceSuggestion> suggestions =
        analyzer.analyze(source, cleaned, before.active(), before.pending());
    List<PreferenceSuggestion> filtered = filterSemanticDuplicates(source.ownerId(), suggestions);
    return () -> {
      if (!filtered.isEmpty()) {
        store.apply(source, before, filtered);
      }
    };
  }

  private List<PreferenceSuggestion> filterSemanticDuplicates(
      String ownerId, List<PreferenceSuggestion> suggestions) {
    if (suggestions == null || suggestions.isEmpty()) {
      return List.of();
    }
    if (semanticGuard == null) {
      return suggestions;
    }
    List<PreferenceSuggestion> kept = new ArrayList<>(suggestions.size());
    for (PreferenceSuggestion suggestion : suggestions) {
      if (isSaveOrObserve(suggestion)
          && semanticGuard.findNearDuplicate(ownerId, suggestion.evidence()).isPresent()) {
        continue;
      }
      kept.add(suggestion);
    }
    return List.copyOf(kept);
  }

  private static boolean isSaveOrObserve(PreferenceSuggestion suggestion) {
    return suggestion != null
        && (suggestion.action() == PreferenceSuggestion.Action.SAVE
            || suggestion.action() == PreferenceSuggestion.Action.OBSERVE);
  }
}
