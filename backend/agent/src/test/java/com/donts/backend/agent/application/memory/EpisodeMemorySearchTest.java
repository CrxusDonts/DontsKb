package com.donts.backend.agent.application.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.memory.dto.EpisodeSearchQuery;
import com.donts.backend.agent.application.memory.port.EpisodeMemoryStore;
import com.donts.backend.common.error.BusinessException;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class EpisodeMemorySearchTest {
  private final EpisodeMemoryStore store = mock(EpisodeMemoryStore.class);
  private final EpisodeMemorySearch search = new EpisodeMemorySearch(store);
  private final UUID owner = UUID.randomUUID();
  private final UUID conversation = UUID.randomUUID();

  @Test
  void classifiesTermsStructurallyWithoutHardcodedStopWords() {
    when(store.search(eq(owner), eq(conversation), any())).thenReturn(List.of());

    search.search(
        owner,
        conversation,
        List.of("How did I fix a bug in Redis? Go AI UI PR v4 1", "上次数据库锁表"),
        14);

    ArgumentCaptor<EpisodeSearchQuery> captor = ArgumentCaptor.forClass(EpisodeSearchQuery.class);
    verify(store).search(eq(owner), eq(conversation), captor.capture());
    EpisodeSearchQuery query = captor.getValue();
    assertThat(query.recentDays()).isEqualTo(14);
    assertThat(query.queries())
        .containsExactly("How did I fix a bug in Redis? Go AI UI PR v4 1", "上次数据库锁表");
    // 1-char ASCII tokens dropped
    assertThat(query.substringTerms()).doesNotContain("a", "i", "1");
    assertThat(query.exactWordTerms()).doesNotContain("a", "i", "1");
    // 2-char Latin/ASCII tokens routed to exactWordTerms
    assertThat(query.exactWordTerms()).containsExactly("in", "go", "ai", "ui", "pr", "v4");
    // >=3-char alphanumeric and >=2-char Han runs + 2-grams routed to substringTerms (no STOP_WORDS
    // removed)
    assertThat(query.substringTerms())
        .contains("how", "did", "fix", "bug", "redis", "上次数据库锁表", "上次", "数据", "锁表");
  }

  @Test
  void allowsPureRecentDaysBrowsingAndEnforcesValidationBounds() {
    when(store.search(eq(owner), eq(conversation), any())).thenReturn(List.of());

    search.search(owner, conversation, List.of(), 7);

    ArgumentCaptor<EpisodeSearchQuery> captor = ArgumentCaptor.forClass(EpisodeSearchQuery.class);
    verify(store).search(eq(owner), eq(conversation), captor.capture());
    assertThat(captor.getValue().queries()).isEmpty();
    assertThat(captor.getValue().hasSparseTerms()).isFalse();
    assertThat(captor.getValue().recentDays()).isEqualTo(7);

    assertThatThrownBy(() -> search.search(owner, conversation, List.of(), null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> search.search(owner, conversation, List.of(), 0))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> search.search(owner, conversation, List.of(), 366))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () -> search.search(owner, conversation, List.of("q1", "q2", "q3", "q4", "q5"), null))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void capsTotalDeduplicatedSparseTermsAtForty() {
    when(store.search(eq(owner), eq(conversation), any())).thenReturn(List.of());
    StringBuilder firstQuery = new StringBuilder();
    StringBuilder secondQuery = new StringBuilder();
    for (int i = 1; i <= 25; i++) {
      firstQuery.append("alpha").append(i).append(' ');
      secondQuery.append("beta").append(i).append(' ');
    }

    search.search(
        owner,
        conversation,
        List.of(firstQuery.toString().strip(), secondQuery.toString().strip()),
        null);

    ArgumentCaptor<EpisodeSearchQuery> captor = ArgumentCaptor.forClass(EpisodeSearchQuery.class);
    verify(store).search(eq(owner), eq(conversation), captor.capture());
    int totalTerms =
        captor.getValue().substringTerms().size() + captor.getValue().exactWordTerms().size();
    assertThat(totalTerms).isEqualTo(40);
  }
}
