package com.donts.backend.knowledge.infrastructure.persistence.operation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;

class KnowledgeOperationCleanupTest {
  @Test
  void prunesRecordsOlderThanThirtyDaysAndHandlesScheduledFailuresGracefully() {
    KnowledgeOperationMapper mapper = mock(KnowledgeOperationMapper.class);
    Instant now = Instant.parse("2026-12-06T12:00:00Z");
    Instant expectedCutoff = now.minus(Duration.ofDays(30));
    when(mapper.pruneExpiredBefore(expectedCutoff)).thenReturn(3);

    KnowledgeOperationCleanup cleanup =
        new KnowledgeOperationCleanup(mapper, Clock.fixed(now, ZoneOffset.UTC));

    assertThat(cleanup.pruneExpired()).isEqualTo(3);
    verify(mapper).pruneExpiredBefore(expectedCutoff);

    when(mapper.pruneExpiredBefore(expectedCutoff)).thenThrow(new IllegalStateException("db down"));
    cleanup.cleanExpired();
  }

  @Test
  void enablesSchedulingAndDefaultsCleanupEnabledPropertyToTrue() {
    assertThat(KnowledgeOperationCleanup.class.isAnnotationPresent(EnableScheduling.class))
        .isTrue();
    ConditionalOnProperty conditional =
        KnowledgeOperationCleanup.class.getAnnotation(ConditionalOnProperty.class);
    assertThat(conditional).isNotNull();
    assertThat(conditional.name()).containsExactly("backend.knowledge.cleanup-enabled");
    assertThat(conditional.havingValue()).isEqualTo("true");
    assertThat(conditional.matchIfMissing()).isTrue();
  }
}
