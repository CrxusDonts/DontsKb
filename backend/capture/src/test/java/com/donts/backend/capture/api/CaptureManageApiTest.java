package com.donts.backend.capture.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.CaptureListPageView;
import com.donts.backend.capture.api.dto.CaptureStatsSummary;
import com.donts.backend.capture.api.dto.CaptureTagCountItem;
import com.donts.backend.capture.api.dto.CreateCaptureCommand;
import com.donts.backend.capture.api.dto.ListCapturesQuery;
import com.donts.backend.capture.api.dto.PromoteCaptureCommand;
import com.donts.backend.capture.api.dto.PromotedDocument;
import com.donts.backend.capture.api.dto.UpdateCaptureCommand;
import com.donts.backend.capture.application.CaptureManageFacade;
import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.support.InMemoryCaptureHarness;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class CaptureManageApiTest {
  private static final String OWNER = "00000000-0000-4000-8000-000000000099";
  private static final String OTHER_OWNER = "00000000-0000-4000-8000-000000000088";

  private InMemoryCaptureHarness harness;
  private CaptureManageApi api;

  @BeforeEach
  void setUp() {
    harness = new InMemoryCaptureHarness();
    harness.captureRepo.registerOwner(OTHER_OWNER);
    api = new CaptureManageFacade(harness.commands, harness.queries, harness.snapshots);
  }

  @Test
  void createReadListUpdateEntriesTagsTrashRestorePromoteAndRefreshSnapshot() {
    CreateCaptureCommand noteCmd =
        CreateCaptureCommand.builder()
            .clientOperationId("00000000-0000-4000-8000-000000000401")
            .title("灵感草稿")
            .rawText("Agent 工具设计要点")
            .entry("初始追记")
            .tags(List.of("架构"))
            .build();
    CaptureDetail note = api.create(OWNER, noteCmd);
    assertThat(note.id()).isNotBlank();
    assertThat(note.kind()).isEqualTo("note");
    assertThat(note.displayTitle()).isEqualTo("灵感草稿");
    assertThat(note.entries()).hasSize(1);
    assertThat(note.tags()).extracting("name").containsExactly("架构");

    harness.clock.advance(Duration.ofSeconds(5));
    CreateCaptureCommand linkCmd =
        CreateCaptureCommand.builder()
            .sourceUrl("https://example.com/article")
            .rawText("值得精读的架构文章")
            .tags(List.of("阅读"))
            .build();
    CaptureDetail link = api.create(OWNER, linkCmd);
    assertThat(link.kind()).isEqualTo("quote");
    assertThat(link.sourceUrl()).isEqualTo("https://example.com/article");

    harness.enrichmentRepo.complete(
        null,
        CaptureEnrichment.builder()
            .captureId(link.id())
            .ownerId(OWNER)
            .status(EnrichmentStatus.READY)
            .summary("文章总结")
            .modelName("gemini-2.5-pro")
            .attempts(1)
            .enrichedAt(harness.clock.instant())
            .updatedAt(harness.clock.instant())
            .build());

    // Stats & tags
    CaptureStatsSummary stats = api.stats(OWNER);
    assertThat(stats.total()).isEqualTo(2);
    assertThat(stats.pinned()).isZero();
    assertThat(stats.archived()).isZero();
    assertThat(stats.trashed()).isZero();

    List<CaptureTagCountItem> tagCounts = api.listTags(OWNER);
    assertThat(tagCounts)
        .extracting(CaptureTagCountItem::name)
        .containsExactlyInAnyOrder("架构", "阅读");

    // List with limit=1 and cursor pagination
    ListCapturesQuery page1Query = ListCapturesQuery.builder().view("all").limit(1).build();
    CaptureListPageView page1 = api.list(OWNER, page1Query);
    assertThat(page1.items()).hasSize(1);
    assertThat(page1.nextCursor()).isNotNull();

    ListCapturesQuery page2Query =
        ListCapturesQuery.builder().view("all").limit(1).cursor(page1.nextCursor()).build();
    CaptureListPageView page2 = api.list(OWNER, page2Query);
    assertThat(page2.items()).hasSize(1);
    assertThat(page2.items().getFirst().id()).isNotEqualTo(page1.items().getFirst().id());

    // Filter by tag & query
    ListCapturesQuery filteredQuery = ListCapturesQuery.builder().tag("阅读").query("文章总结").build();
    CaptureListPageView filtered = api.list(OWNER, filteredQuery);
    assertThat(filtered.items()).extracting("id").containsExactly(link.id());

    // Update (pin + title with CAS)
    UpdateCaptureCommand updateCmd =
        UpdateCaptureCommand.builder()
            .title("更新标题")
            .pinned(true)
            .baseRevision(note.revision())
            .build();
    CaptureDetail updated = api.update(OWNER, note.id(), updateCmd);
    assertThat(updated.title()).isEqualTo("更新标题");
    assertThat(updated.pinned()).isTrue();
    assertThat(updated.revision()).isEqualTo(note.revision() + 1);

    // CAS mismatch fails
    UpdateCaptureCommand staleCmd =
        UpdateCaptureCommand.builder().archived(true).baseRevision(note.revision()).build();
    assertThatThrownBy(() -> api.update(OWNER, note.id(), staleCmd))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));

    // Entry lifecycle: add -> update -> delete
    CaptureDetail withEntry = api.addEntry(OWNER, note.id(), "第二条追记");
    assertThat(withEntry.entries()).hasSize(2);
    String secondEntryId = withEntry.entries().get(1).id();

    CaptureDetail editedEntry = api.updateEntry(OWNER, note.id(), secondEntryId, "修改后的追记");
    assertThat(editedEntry.entries().get(1).body()).isEqualTo("修改后的追记");

    CaptureDetail removedEntry = api.deleteEntry(OWNER, note.id(), secondEntryId);
    assertThat(removedEntry.entries()).hasSize(1);

    // Tag add & remove
    CaptureDetail tagAdded = api.addTag(OWNER, note.id(), "重要");
    assertThat(tagAdded.tags()).extracting("name").contains("重要");

    CaptureDetail tagRemoved = api.removeTag(OWNER, note.id(), "重要");
    assertThat(tagRemoved.tags()).extracting("name").doesNotContain("重要");

    // Refresh snapshot on link capture
    int beforeSignals = harness.workerSignal.snapshotSignals.get();
    CaptureDetail refreshed = api.refreshSnapshot(OWNER, link.id());
    assertThat(refreshed.snapshot()).isNotNull();
    assertThat(refreshed.snapshot().status()).isEqualTo("pending");
    assertThat(harness.workerSignal.snapshotSignals.get()).isGreaterThan(beforeSignals);

    // Promote to document
    PromoteCaptureCommand promoteCmd = PromoteCaptureCommand.builder().title("沉淀正式文档").build();
    PromotedDocument promoted = api.promote(OWNER, note.id(), promoteCmd);
    assertThat(promoted.documentId()).isNotBlank();
    assertThat(promoted.title()).isEqualTo("沉淀正式文档");
    assertThat(harness.knowledgeApi.lastCreatedTitle).isEqualTo("沉淀正式文档");

    // Trash & restore (and trashed capture can still be read via get before restore)
    CaptureDetail trashed = api.trash(OWNER, note.id());
    assertThat(trashed.trashedAt()).isNotNull();
    assertThat(api.get(OWNER, note.id()).trashedAt()).isNotNull();
    assertThat(api.stats(OWNER).trashed()).isEqualTo(1);

    CaptureDetail restored = api.restore(OWNER, note.id());
    assertThat(restored.trashedAt()).isNull();
    assertThat(api.stats(OWNER).trashed()).isZero();
  }

  @Test
  void enforcesOwnerIsolationAndRejectsBlankOwnerOrInvalidInputs() {
    CreateCaptureCommand cmd = CreateCaptureCommand.builder().rawText("仅归属者可见").build();
    CaptureDetail created = api.create(OWNER, cmd);

    assertThat(api.list(OTHER_OWNER, null).items()).isEmpty();
    assertThatThrownBy(() -> api.get(OTHER_OWNER, created.id()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    assertThatThrownBy(() -> api.trash(OTHER_OWNER, created.id()))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
    assertThatThrownBy(() -> api.addTag(OTHER_OWNER, created.id(), "偷看"))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

    assertThatThrownBy(() -> api.stats("  "))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    UpdateCaptureCommand conflicting =
        UpdateCaptureCommand.builder().clearTitle(true).title("冲突标题").build();
    assertThatThrownBy(() -> api.update(OWNER, created.id(), conflicting))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }

  @Test
  void neverExposesPermanentDeleteOnPublicApiContract() {
    List<String> methodNames =
        Arrays.stream(CaptureManageApi.class.getMethods()).map(Method::getName).toList();
    assertThat(methodNames)
        .doesNotContain("deletePermanently", "delete", "purge", "emptyTrash", "hardDelete");
    assertThat(methodNames).contains("trash", "restore", "deleteEntry");
  }
}
