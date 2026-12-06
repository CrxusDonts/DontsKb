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
      new PendingPreferenceCandidate("key", "月报", "月报", "月报按时间排列");
  private final PreferenceEvidence evidence =
      new PreferenceEvidence("月报", "月报", "按时间排列", "我喜欢月报按时间排列");

  private MemoryEvidenceSource source(String quote, boolean userAuthored) {
    return new MemoryEvidenceSource(
        "message", quote, now, true, "owner", "conversation", "task", userAuthored);
  }

  @Test
  void delayedOlderTaskCannotPromoteOrReplaceNewerPendingObservation() {
    when(mapper.pendingPreference(eq("owner"), anyString()))
        .thenReturn(new PendingPreference("other", "some-other-assertion", now.plusSeconds(1)));
    var original = source(evidence.quote(), true);
    memories.confirm(original, evidence, candidate);
    assertThat(memories.observePending(original, evidence)).isEqualTo(PreferenceOutcome.OBSERVED);
    verify(mapper, never()).insertPreference(any(), any(), any(), any(), any(), any());
    verify(mapper, never()).recordEvidence(any(), any(), any(), any(), any(), any(), any());
  }

  @Test
  void sameTaskOrScopeMismatchCannotSelfPromotePendingObservation() {
    var wrongScope = new PreferenceEvidence("月报", "周报", "按时间排列", null);
    when(mapper.pendingPreference("owner", "key"))
        .thenReturn(new PendingPreference("other-task", "original", now.minusSeconds(1)));
    memories.confirm(source("周报按时间排列", true), wrongScope, candidate);

    when(mapper.pendingPreference("owner", "key"))
        .thenReturn(new PendingPreference("task", "original", now.minusSeconds(1)));
    memories.confirm(source(evidence.quote(), true), evidence, candidate);
    verify(mapper, never()).insertPreference(any(), any(), any(), any(), any(), any());
  }

  @Test
  void syntheticTaskMessageCannotSaveOrObservePreferences() {
    var explicit = new PreferenceEvidence("月报", "月报", "按日期排列", null);
    assertThat(memories.saveFromReview(source("合成任务", false), explicit))
        .isEqualTo(PreferenceOutcome.REJECTED);
    assertThat(memories.observePending(source("合成任务", false), explicit))
        .isEqualTo(PreferenceOutcome.REJECTED);
    verify(mapper, never()).insertPreference(any(), any(), any(), any(), any(), any());
  }

  @Test
  void activeAndPendingQuotasAllowUpToFiveHundredEntries() {
    when(mapper.countActive("owner")).thenReturn(499, 500);
    assertThat(memories.saveFromReview(source("记下来", true), evidence))
        .isEqualTo(PreferenceOutcome.SAVED);
    assertThat(memories.saveFromReview(source("记下来", true), evidence))
        .isEqualTo(PreferenceOutcome.REJECTED);

    when(mapper.evidenceCount("owner")).thenReturn(500);
    assertThat(memories.observePending(source("我平时喜欢按时间排", true), evidence))
        .isEqualTo(PreferenceOutcome.REJECTED);
  }
}
