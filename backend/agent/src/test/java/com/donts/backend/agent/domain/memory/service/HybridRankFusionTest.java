package com.donts.backend.agent.domain.memory.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class HybridRankFusionTest {
  private static final Instant NOW = Instant.parse("2026-12-06T12:00:00Z");

  @Test
  void rrfRanksDualHitAboveSinglePathHits() {
    List<String> sparse = List.of("sparse-top", "dual-hit", "sparse-third");
    List<List<String>> dense =
        List.of(List.of("dense-top", "dual-hit"), List.of("other-dense", "dense-top"));
    Map<String, Instant> updatedAt =
        Map.of(
            "sparse-top", NOW,
            "dense-top", NOW,
            "dual-hit", NOW,
            "sparse-third", NOW,
            "other-dense", NOW);

    List<String> fused = HybridRankFusion.fuse(sparse, dense, updatedAt, NOW, true, 8);

    // dual-hit: 1/62 + 1/62 = 0.03226 > dense-top / other-dense / sparse-top (all tied at 1/61,
    // broken by id ASC)
    assertThat(fused).startsWith("dual-hit");
    assertThat(fused)
        .containsExactly("dual-hit", "dense-top", "other-dense", "sparse-top", "sparse-third");
  }

  @Test
  void denseTakesBestRankAcrossMultipleQueryLists() {
    List<String> sparse = List.of();
    List<List<String>> dense =
        List.of(List.of("doc-a", "doc-b", "doc-c", "doc-target"), List.of("doc-target", "doc-d"));
    Map<String, Instant> updatedAt =
        Map.of("doc-a", NOW, "doc-b", NOW, "doc-c", NOW, "doc-d", NOW, "doc-target", NOW);

    List<String> fused = HybridRankFusion.fuse(sparse, dense, updatedAt, NOW, false, 3);

    // doc-a and doc-target both have best dense rank 1 -> tie broken by id ASC
    assertThat(fused).containsExactly("doc-a", "doc-target", "doc-b");
  }

  @Test
  void recencyDecayFavorsRecentEpisodeAtEqualRelevanceWithoutBuryingMuchMoreRelevantOldEpisode() {
    Instant recent = NOW.minus(Duration.ofDays(1));
    Instant old = NOW.minus(Duration.ofDays(180));

    // Equal relevance (both single-hit rank 1): recent beats old.
    List<String> equalRelevance =
        HybridRankFusion.fuse(
            List.of("old-equal"),
            List.of(List.of("recent-equal")),
            Map.of("old-equal", old, "recent-equal", recent),
            NOW,
            true,
            8);
    assertThat(equalRelevance).containsExactly("recent-equal", "old-equal");

    // Much more relevant old episode (dual-hit rank 1+1: rrf=2/61 * ~0.75 = 0.0246)
    // still beats less relevant recent episode (single-hit rank 1: rrf=1/61 * ~0.99 = 0.0162).
    List<String> relevantOldVsRecent =
        HybridRankFusion.fuse(
            List.of("old-dual-hit", "recent-single"),
            List.of(List.of("old-dual-hit")),
            Map.of("old-dual-hit", old, "recent-single", recent),
            NOW,
            true,
            8);
    assertThat(relevantOldVsRecent).containsExactly("old-dual-hit", "recent-single");
  }

  @Test
  void personalMemoryModeDisablesRecencyDecayAndBreaksTiesByUpdatedAtDesc() {
    Instant veryOld = NOW.minus(Duration.ofDays(365));
    Instant today = NOW;

    // Without recency decay, rank 1 from 1 year ago beats rank 2 from today.
    List<String> fused =
        HybridRankFusion.fuse(
            List.of("old-rank1", "new-rank2"),
            List.of(),
            Map.of("old-rank1", veryOld, "new-rank2", today),
            NOW,
            false,
            8);
    assertThat(fused).containsExactly("old-rank1", "new-rank2");

    // On exact RRF tie (both rank 1 in different paths), newer updatedAt breaks the tie.
    List<String> tieBroken =
        HybridRankFusion.fuse(
            List.of("old-tie"),
            List.of(List.of("new-tie")),
            Map.of("old-tie", veryOld, "new-tie", today),
            NOW,
            false,
            8);
    assertThat(tieBroken).containsExactly("new-tie", "old-tie");
  }

  @Test
  void missingUpdatedAtUsesBaseDecayFactorAndRespectsLimit() {
    List<String> fused =
        HybridRankFusion.fuse(
            List.of("missing-ts", "recent-ts", "third"),
            List.of(),
            Map.of("recent-ts", NOW, "third", NOW),
            NOW,
            true,
            2);

    // missing-ts: (1/61)*0.75 = 0.01230; recent-ts: (1/62)*1.0 = 0.01613; third: (1/63)*1.0 =
    // 0.01587
    assertThat(fused).containsExactly("recent-ts", "third");
    assertThat(HybridRankFusion.fuse(List.of("a"), List.of(), Map.of(), NOW, true, 0)).isEmpty();
  }
}
