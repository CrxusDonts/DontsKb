package com.donts.backend.asset;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.domain.model.AssetObjectKeys;
import com.donts.backend.common.error.BusinessException;
import org.junit.jupiter.api.Test;

class AgentAssetPlacementTest {
  static final String OWNER = "00000000-0000-4000-8000-000000000001";
  static final String CONVERSATION = "00000000-0000-4000-8000-000000000002";
  static final String TASK = "00000000-0000-4000-8000-000000000003";
  static final String SLOT = "00000000-0000-4000-8000-000000000004";

  @Test
  void taskAndArtifactKeysFollowConfirmedPrefixes() {
    var input = new TaskFilePlacement(CONVERSATION, TASK, TaskFileArea.INPUTS, SLOT, "data.csv");
    assertThat(AssetObjectKeys.key(OWNER, input))
        .isEqualTo(
            "agent/"
                + OWNER
                + "/conversations/"
                + CONVERSATION
                + "/tasks/"
                + TASK
                + "/inputs/"
                + SLOT
                + "/data.csv");
    var artifact = new ArtifactFilePlacement(SLOT, 2, ArtifactFileArea.SOURCE, "绘图/plot.py");
    assertThat(AssetObjectKeys.key(OWNER, artifact))
        .isEqualTo("agent/" + OWNER + "/artifacts/" + SLOT + "/versions/v2/source/绘图/plot.py");
    assertThat(
            AssetObjectKeys.key(
                OWNER,
                new TaskFilePlacement(
                    CONVERSATION, TASK, TaskFileArea.SNAPSHOTS, SLOT, "workspace.tar")))
        .endsWith("/snapshots/" + SLOT + "/workspace.tar");
    assertThat(
            AssetObjectKeys.key(
                OWNER,
                new TaskFilePlacement(
                    CONVERSATION, TASK, TaskFileArea.OUTPUTS, SLOT, "outputs/chart.png")))
        .isEqualTo(
            "agent/"
                + OWNER
                + "/conversations/"
                + CONVERSATION
                + "/tasks/"
                + TASK
                + "/outputs/"
                + SLOT
                + "/outputs/chart.png");
  }

  @Test
  void rejectsInvalidPathsBeforeStorage() {
    for (String path :
        new String[] {
          "../x",
          "/x",
          "a//b",
          "a\\b",
          "a:b",
          "a/./b",
          "x".repeat(257),
          "a/b/c/d/e/f/g/h/i",
          "secret\nfile"
        }) {
      assertThatThrownBy(() -> new ArtifactFilePlacement(SLOT, 1, ArtifactFileArea.SOURCE, path))
          .isInstanceOf(IllegalArgumentException.class);
    }
    assertThatThrownBy(
            () ->
                AssetObjectKeys.key(
                    "../owner",
                    new ArtifactFilePlacement(SLOT, 1, ArtifactFileArea.SOURCE, "main.py")))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void normalizationCannotCreateDifferentKeysForTheSamePath() {
    assertThat(
            AssetObjectKeys.key(
                OWNER, new ArtifactFilePlacement(SLOT, 1, ArtifactFileArea.SOURCE, "e\u0301.py")))
        .isEqualTo("agent/" + OWNER + "/artifacts/" + SLOT + "/versions/v1/source/é.py");
  }
}
