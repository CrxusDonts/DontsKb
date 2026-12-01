package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

/** 在队列提交事务内复用前台写入的证据校验与权限判定。 */
@Repository
@RequiredArgsConstructor
public class MybatisPreferenceReviewStore implements PreferenceReviewStore {
  /** 对比用的当前生效记忆及临时候选。 */
  private final PreferenceReviewMapper reviews;

  /** 执行经用户原话支持的修改。 */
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
        case OBSERVE -> memories.observe(source, suggestion.evidence());
        case CONFIRM ->
            before.pending().stream()
                .filter(candidate -> candidate.key().equals(suggestion.memoryId()))
                .findFirst()
                .ifPresent(candidate -> memories.confirm(source, suggestion.evidence(), candidate));
        case DUPLICATE -> {
          // 已有相同语义的记忆，无需覆盖其原话或修订。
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
            memories.forget(
                source,
                suggestion.memoryId(),
                suggestion.revision(),
                suggestion.evidence().quote());
          }
        }
      }
    }
  }
}
