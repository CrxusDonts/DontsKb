package com.donts.backend.agent.infrastructure.persistence.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.identity.api.OwnerLockApi;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class PreferenceConfirmationTest {
  private final PersonalMemoryMapper mapper = mock(PersonalMemoryMapper.class);
  private final MybatisPersonalMemoryStore memories =
      new MybatisPersonalMemoryStore(
          mapper, mock(ConversationMapper.class), mock(OwnerLockApi.class));
  private final Instant now = Instant.parse("2026-01-01T12:00:00Z");
  private final PendingPreferenceCandidate candidate =
      new PendingPreferenceCandidate("key", "月报", "月报", "我喜欢月报按日期排列");
  private final PreferenceEvidence evidence =
      new PreferenceEvidence("月报", "月报", "按时间排列", "我喜欢月报按时间排列");

  private MemoryEvidenceSource source(String quote, boolean userAuthored) {
    return new MemoryEvidenceSource(
        "message", quote, now, true, null, "owner", "conversation", "task", userAuthored);
  }

  @Test
  void delayedOlderTaskCannotPromoteOrReplaceNewerEvidence() {
    when(mapper.pendingPreference(eq("owner"), anyString()))
        .thenReturn(new PendingPreference("other", "some-other-assertion", now.plusSeconds(1)));
    var original = source(evidence.quote(), true);
    memories.confirm(original, evidence, candidate);
    assertThat(memories.observe(original, evidence)).isEqualTo(PreferenceOutcome.OBSERVED);
    verify(mapper, never()).insertPreference(any(), any(), any(), any(), any(), any());
    verify(mapper, never()).recordEvidence(any(), any(), any(), any(), any(), any());
  }

  @Test
  void modelCannotPromoteOppositeOrSingleTaskPreferences() {
    var opposite = new PreferenceEvidence("月报", "月报", "不要按时间排列", "我不喜欢月报按时间排列");
    memories.confirm(source(opposite.quote(), true), opposite, candidate);
    when(mapper.pendingPreference("owner", "key"))
        .thenReturn(new PendingPreference("task", "original", now.minusSeconds(1)));
    memories.confirm(source(evidence.quote(), true), evidence, candidate);
    verify(mapper, never()).insertPreference(any(), any(), any(), any(), any(), any());
  }

  @Test
  void syntheticTaskMessageCannotBecomeAnExplicitPreference() {
    var explicit = new PreferenceEvidence("月报", "月报", "按日期排列", "以后我的月报按日期排列");
    assertThat(memories.observe(source(explicit.quote(), false), explicit))
        .isEqualTo(PreferenceOutcome.REJECTED);
    verify(mapper, never()).insertPreference(any(), any(), any(), any(), any(), any());
  }
}
