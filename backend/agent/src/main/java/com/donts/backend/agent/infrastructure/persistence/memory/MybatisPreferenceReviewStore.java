package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** 在队列提交事务内复用个人记忆存储的安全、配额、归属与版本校验，按后台模型语义建议执行保存、观察、印证、更正或撤回。 */
@Repository
@RequiredArgsConstructor
public class MybatisPreferenceReviewStore implements PreferenceReviewStore {
  /** 对比用的当前生效记忆及临时候选。 */
  private final PreferenceReviewMapper reviews;

  /** 个人记忆持久化写入入口。 */
  private final MybatisPersonalMemoryStore memories;

  @Override
  public PreferenceReviewSnapshot snapshot(String owner) {
    return new PreferenceReviewSnapshot(reviews.active(owner), reviews.pending(owner));
  }

  @Override
  public void apply(
      MemoryReviewSource original,
      PreferenceReviewSnapshot before,
      List<PreferenceSuggestion> suggestions) {
    if (!before.equals(snapshot(original.ownerId()))) {
      throw new IllegalStateException("偏好在分析期间已变更");
    }
    MemoryEvidenceSource source = MemoryEvidenceSource.reviewed(original);
    for (PreferenceSuggestion suggestion : suggestions) {
      switch (suggestion.action()) {
        case SAVE -> memories.saveFromReview(source, suggestion.evidence());
        case OBSERVE -> memories.observePending(source, suggestion.evidence());
        case CONFIRM ->
            before.pending().stream()
                .filter(candidate -> candidate.key().equals(suggestion.memoryId()))
                .findFirst()
                .ifPresent(candidate -> memories.confirm(source, suggestion.evidence(), candidate));
        case DUPLICATE -> {
          // 已有相同语义的记忆，无需覆盖其正文或修订。
        }
        case CORRECT, FORGET -> {
          if (memories.alreadyHandled(source, suggestion.action().getCode(), suggestion.memoryId())
              || before.active().stream()
                  .noneMatch(
                      m ->
                          m.id().equals(suggestion.memoryId())
                              && Long.valueOf(m.revision()).equals(suggestion.revision()))) {
            continue;
          }
          if (suggestion.action() == PreferenceSuggestion.Action.CORRECT) {
            memories.correct(
                source, suggestion.memoryId(), suggestion.revision(), suggestion.evidence());
          } else {
            memories.forget(source, suggestion.memoryId(), suggestion.revision());
          }
        }
      }
    }
  }
}
