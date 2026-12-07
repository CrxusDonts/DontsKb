package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.conversation.dto.MemoryUpdateItem;
import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceReviewSnapshot;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.memory.port.PreferenceReviewStore;
import java.util.ArrayList;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 在队列提交事务内复用个人记忆存储的安全、配额、归属与版本校验，按后台模型语义建议执行保存、观察、印证、更正或撤回，并汇总发布记忆变更事件。 */
@Repository
public class MybatisPreferenceReviewStore implements PreferenceReviewStore {
  /** 对比用的当前生效记忆及临时候选。 */
  private final PreferenceReviewMapper reviews;

  /** 个人记忆持久化写入入口。 */
  private final MybatisPersonalMemoryStore memories;

  /** 可选会话记忆变更回执事件发布器。 */
  private final PersonalMemoryEventPublisher eventPublisher;

  /** Spring 自动装配构造器。 */
  @Autowired
  public MybatisPreferenceReviewStore(
      PreferenceReviewMapper reviews,
      MybatisPersonalMemoryStore memories,
      ObjectProvider<PersonalMemoryEventPublisher> eventPublisherProvider) {
    this(
        reviews,
        memories,
        eventPublisherProvider == null ? null : eventPublisherProvider.getIfAvailable());
  }

  /** 兼容二参数构造器。 */
  public MybatisPreferenceReviewStore(
      PreferenceReviewMapper reviews, MybatisPersonalMemoryStore memories) {
    this(reviews, memories, (PersonalMemoryEventPublisher) null);
  }

  MybatisPreferenceReviewStore(
      PreferenceReviewMapper reviews,
      MybatisPersonalMemoryStore memories,
      PersonalMemoryEventPublisher eventPublisher) {
    this.reviews = reviews;
    this.memories = memories;
    this.eventPublisher = eventPublisher;
  }

  @Override
  public PreferenceReviewSnapshot snapshot(String owner) {
    return new PreferenceReviewSnapshot(reviews.active(owner), reviews.pending(owner));
  }

  @Override
  @Transactional
  public void apply(
      MemoryReviewSource original,
      PreferenceReviewSnapshot before,
      List<PreferenceSuggestion> suggestions) {
    if (!before.equals(snapshot(original.ownerId()))) {
      throw new IllegalStateException("偏好在分析期间已变更");
    }
    MemoryEvidenceSource source = MemoryEvidenceSource.reviewed(original);
    List<MemoryUpdateItem> mutatedItems = new ArrayList<>();
    for (PreferenceSuggestion suggestion : suggestions) {
      MemoryMutationResult mutation = applyOne(source, before, suggestion);
      if (mutation != null && mutation.eventItem() != null) {
        mutatedItems.add(mutation.eventItem());
      }
    }
    if (eventPublisher != null && !mutatedItems.isEmpty()) {
      eventPublisher.publishBackgroundMutations(
          original.ownerId(), original.conversationId(), original.taskId(), mutatedItems);
    }
  }

  private MemoryMutationResult applyOne(
      MemoryEvidenceSource source,
      PreferenceReviewSnapshot before,
      PreferenceSuggestion suggestion) {
    return switch (suggestion.action()) {
      case SAVE -> memories.saveFromReviewMutation(source, suggestion.evidence());
      case OBSERVE -> memories.observePendingMutation(source, suggestion.evidence());
      case CONFIRM ->
          before.pending().stream()
              .filter(candidate -> candidate.key().equals(suggestion.memoryId()))
              .findFirst()
              .map(candidate -> memories.confirmMutation(source, suggestion.evidence(), candidate))
              .orElse(null);
      case DUPLICATE -> null;
      case CORRECT, FORGET -> {
        if (memories.alreadyHandled(source, suggestion.action().getCode(), suggestion.memoryId())
            || before.active().stream()
                .noneMatch(
                    m ->
                        m.id().equals(suggestion.memoryId())
                            && Long.valueOf(m.revision()).equals(suggestion.revision()))) {
          yield null;
        }
        if (suggestion.action() == PreferenceSuggestion.Action.CORRECT) {
          yield memories.correctMutation(
              source, suggestion.memoryId(), suggestion.revision(), suggestion.evidence());
        }
        yield memories.forgetMutation(source, suggestion.memoryId(), suggestion.revision());
      }
    };
  }
}
