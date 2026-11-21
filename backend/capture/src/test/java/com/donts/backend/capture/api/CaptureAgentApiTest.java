package com.donts.backend.capture.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.capture.api.CaptureAgentApi.Snapshot;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.ClientSnapshotDraft;
import com.donts.backend.capture.support.InMemoryCaptureHarness;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import org.junit.jupiter.api.Test;

class CaptureAgentApiTest {
  private static final String OWNER = "00000000-0000-4000-8000-000000000099";

  @Test
  void agentFacadeValidatesCreatesAndReadsRichV2ContextWhilePreservingLegacyOverloads() {
    InMemoryCaptureHarness harness = new InMemoryCaptureHarness();

    assertThat(harness.agentFacade.validateNote("Agent标题", "合法笔记正文"))
        .isEqualTo(new Note("Agent标题", "合法笔记正文"));
    assertThatThrownBy(() -> harness.agentFacade.validateNote(null, "   "))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(() -> harness.agentFacade.validateNote(null, "https://example.com/url-only"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    Snapshot createdNote =
        harness.agentFacade.createNote(
            OWNER, "00000000-0000-4000-8000-000000000301", new Note("Agent笔记", "来自智能体的摘录"));
    assertThat(createdNote.id()).isNotNull();
    assertThat(createdNote.title()).isEqualTo("Agent笔记");
    assertThat(createdNote.text()).isEqualTo("来自智能体的摘录");

    // Create a rich card with snapshot, enrichment, tags & entry
    var rich =
        harness.commands.create(
            OWNER,
            CaptureCreationInput.builder()
                .clientOperationId("00000000-0000-4000-8000-000000000302")
                .rawText("原始引用句子")
                .sourceUrl("https://example.com/paper")
                .title("论文笔记")
                .entry("追记补充说明")
                .tags(List.of("科研"))
                .clientSnapshot(ClientSnapshotDraft.builder().readableMarkdown("完整论文网页正文。").build())
                .build());
    harness.enrichmentRepo.complete(
        null,
        CaptureEnrichment.builder()
            .captureId(rich.id())
            .ownerId(OWNER)
            .status(EnrichmentStatus.READY)
            .summary("AI 生成摘要")
            .imageCaption("图片识别结果")
            .modelName("gemini-2.5-pro")
            .attempts(1)
            .enrichedAt(harness.clock.instant())
            .updatedAt(harness.clock.instant())
            .build());

    Snapshot snap = harness.agentFacade.read(OWNER, rich.id());
    assertThat(snap.title()).isEqualTo("论文笔记");
    assertThat(snap.summary()).isEqualTo("AI 生成摘要");
    assertThat(snap.imageCaption()).isEqualTo("图片识别结果");
    assertThat(snap.readableMarkdown()).isEqualTo("完整论文网页正文。");
    assertThat(snap.tags()).containsExactly("科研");
    assertThat(snap.entries()).containsExactly("追记补充说明");

    // Trashed capture is unreadable via Agent API
    harness.commands.trash(OWNER, rich.id());
    assertThatThrownBy(() -> harness.agentFacade.read(OWNER, rich.id()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

    // Legacy 5-arg and 7-arg Snapshot constructors remain binary compatible
    Snapshot legacy5 = new Snapshot("id-1", "title", "raw", null, 1L);
    Snapshot legacy7 =
        new Snapshot("id-1", "title", "raw", null, 2L, "quote", "https://example.com");
    assertThat(legacy5.tags()).isEmpty();
    assertThat(legacy7.sourceUrl()).isEqualTo("https://example.com");
  }
}
