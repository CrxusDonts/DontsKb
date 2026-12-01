package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 定时清理同一账号同一范围内原文完全相同的记录，保留用户修订过的版本。 */
@Repository
@RequiredArgsConstructor
public class DuplicatePreferenceCleanup {
  /** 有待清理的账号。 */
  private final PreferenceReviewMapper reviews;

  /** 在账号锁内重新读取当前生效记录。 */
  private final MybatisPersonalMemoryStore memories;

  /** 与前台修改和设置共用的锁。 */
  private final OwnerLockApi owners;

  @Transactional
  public void prune() {
    String owner = reviews.ownerWithDuplicates();
    if (owner == null
        || !owners.lockOwner("agent.memory", owner)
        || !memories.settings(owner).enabled()) {
      return;
    }
    Set<ScopedText> seen = new HashSet<>();
    memories.list(owner).stream()
        .sorted(
            Comparator.comparingLong(PersonalMemory::revision)
                .reversed()
                .thenComparing(PersonalMemory::createdAt)
                .thenComparing(PersonalMemory::id))
        .forEach(
            memory -> {
              if (!seen.add(new ScopedText(memory.scope(), memory.content().trim()))
                  && memory.revision() == 1) {
                memories.retireDuplicate(owner, memory);
              }
            });
  }

  /**
   * 同一范围下的直接原文。
   * @param scope 适用范围
   * @param text 偏好原文
   */
  private record ScopedText(String scope, String text) {}
}
