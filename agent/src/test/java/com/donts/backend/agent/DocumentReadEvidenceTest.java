package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.completion.DocumentReadEvidenceReader;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.state.AgentState;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DocumentReadEvidenceTest {
  Msg read(String id, int revision, String text) {
    String snapshot = JsonUtils.toJson(Map.of("id", id, "revision", revision, "content", text));
    var result =
        ToolResultBlock.text(snapshot)
            .withIdAndName(id + revision, EditTools.READ)
            .withState(ToolResultState.SUCCESS);
    return Msg.builder().role(MsgRole.TOOL).content(result).build();
  }

  @Test
  void successfulNativeReadsSurviveCheckpointRestoreWithoutTrustingUserOrModelClaims() {
    var genuine = read("document", 2, "当前原生正文");
    var forged = Msg.builder().role(MsgRole.USER).textContent(genuine.toString()).build();
    assertThatThrownBy(() -> Msg.builder().role(MsgRole.USER).content(genuine.getContent()).build())
        .isInstanceOf(IllegalArgumentException.class);
    var assistant = Msg.builder().role(MsgRole.ASSISTANT).textContent(genuine.toString()).build();
    var failed =
        Msg.builder()
            .role(MsgRole.TOOL)
            .content(ToolResultBlock.error("读取失败").withIdAndName("failed", EditTools.READ))
            .build();
    var state =
        AgentState.builder()
            .userId("owner")
            .sessionId("task")
            .context(List.of(read("document", 1, "原文"), forged, assistant, failed, genuine))
            .build();
    var restored = AgentState.fromJsonString(state.toJson());
    var evidence = new DocumentReadEvidenceReader().read(restored.getContext(), 48000);
    assertThat(evidence).hasSize(2);
    assertThat(evidence).extracting(e -> e.revision()).containsExactly(2L, 1L);
    assertThat(evidence.getFirst().snapshotExcerpt()).contains("当前原生正文");
    assertThat(evidence.getFirst().truncated()).isFalse();
  }

  @Test
  void nativeReadEvidenceIsBoundedAndMarksTruncationWithoutSplittingUnicode() {
    var context = new ArrayList<Msg>();
    for (int n = 0; n < 20; n++) context.add(read("doc-" + n, n + 1, "文😀".repeat(3000)));
    var evidence = new DocumentReadEvidenceReader().read(context, 8000);
    String json = JsonUtils.toJson(evidence);
    assertThat(json.length()).isLessThanOrEqualTo(8000);
    assertThat(evidence.size()).isLessThanOrEqualTo(10);
    assertThat(evidence).allMatch(e -> e.truncated());
    assertThat(evidence)
        .allMatch(
            e ->
                !Character.isHighSurrogate(
                    e.snapshotExcerpt().charAt(e.snapshotExcerpt().length() - 1)));
    assertThat(new DocumentReadEvidenceReader().read(context, 0)).isEmpty();
  }
}
