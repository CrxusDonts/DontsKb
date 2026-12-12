package com.donts.backend.knowledge.exchange;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeExportService;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeImportService;
import com.donts.backend.knowledge.application.exchange.dto.ExportDocument;
import com.donts.backend.knowledge.application.exchange.dto.ImportReceipt;
import com.donts.backend.knowledge.application.exchange.workspace.ImportTransactions;
import com.donts.backend.knowledge.application.exchange.workspace.WorkspaceExporter;
import com.donts.backend.knowledge.application.exchange.workspace.WorkspaceImporter;
import com.donts.backend.knowledge.application.exchange.workspace.planning.ImportPlanner;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation.ImportedDocument;
import com.donts.backend.knowledge.domain.exchange.model.ImportPlan;
import com.donts.backend.knowledge.domain.exchange.model.ImportState;
import com.donts.backend.knowledge.domain.exchange.model.SourceFile;
import com.donts.backend.knowledge.domain.exchange.repository.ImportRepository;
import com.donts.backend.knowledge.infrastructure.exchange.archive.ZipArchives;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ExchangeOperationTest {
  /**
   * 交换文件的 Markdown 转换边界。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  private final KnowledgeImportService imports = mock(KnowledgeImportService.class);

  /**
   * 模拟私有附件 API。
   */
  private final AssetApi assets = mock(AssetApi.class);

  /**
   * 模拟导入操作读写。
   */
  private final ImportRepository repository = mock(ImportRepository.class);

  /**
   * 记录实际写入状态以校验失败和幂等。
   */
  private final Map<String, ImportOperation> stored = new HashMap<>();

  /**
   * 导入预检与规划。
   */
  private final ImportPlanner planner = new ImportPlanner(knowledge);

  /**
   * 直接调用导入事务类的方法，不经过 Spring 事务代理。
   */
  private final ImportTransactions transactions =
      new ImportTransactions(repository, imports, Clock.fixed(Instant.EPOCH, ZoneOffset.UTC));

  /**
   * 被测上传与确认流程。
   */
  private final WorkspaceImporter importer = new WorkspaceImporter(planner, transactions, assets);

  @BeforeEach
  void setUp() {
    when(repository.lockOwner("owner")).thenReturn(true);
    when(repository.find(anyString(), anyString()))
        .thenAnswer(
            call ->
                Optional.ofNullable(stored.get(call.getArgument(0) + ":" + call.getArgument(1))));
    doAnswer(
            call -> {
              ImportOperation operation = call.getArgument(1);
              stored.put(call.getArgument(0) + ":" + operation.operationId(), operation);
              return null;
            })
        .when(repository)
        .insert(anyString(), any());
    doAnswer(
            call -> {
              ImportOperation operation = call.getArgument(1);
              stored.put(call.getArgument(0) + ":" + operation.operationId(), operation);
              return null;
            })
        .when(repository)
        .update(anyString(), any());
  }

  @Test
  void confirmationUploadsOutsideReservationAndReplaysOriginalReceiptWithoutDuplicateWrites() {
    List<SourceFile> files =
        List.of(
            new SourceFile(
                "work.html", "<title>作品</title><p>原文</p>".getBytes(StandardCharsets.UTF_8)));
    String operation = UUID.randomUUID().toString();
    ImportPlan plan = planner.plan(files);
    when(assets.upload(anyString(), anyString(), anyString(), any()))
        .thenAnswer(
            call -> {
              assertThat(stored.get("owner:" + operation).state()).isEqualTo(ImportState.UPLOADING);
              byte[] bytes = call.getArgument(3);
              return AssetView.builder()
                  .id(UUID.randomUUID().toString())
                  .fileName(call.getArgument(1))
                  .contentType(call.getArgument(2))
                  .size(bytes.length)
                  .sha256(ImportPlanner.sha256(bytes))
                  .createdAt(Instant.EPOCH)
                  .build();
            });
    ImportOperation result = importer.confirm("owner", files, plan.digest(), operation);
    ImportOperation replay = importer.confirm("owner", files, plan.digest(), operation);
    assertThat(result.state()).isEqualTo(ImportState.COMPLETED);
    assertThat(replay).isEqualTo(result);
    assertThat(result.documents()).hasSize(1);
    assertThat(result.uploadedAssetIds()).hasSize(1);
    verify(assets, times(1)).upload(anyString(), anyString(), anyString(), any());
    verify(imports, times(1)).create(anyString(), anyList());
    assertThatThrownBy(
            () -> importer.confirm("owner", files, "0".repeat(64), UUID.randomUUID().toString()))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> transactions.get("other", operation))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void resourceFailureRecordsConfirmedUploadsAndNeverCreatesPartialPagesOrRetriesAutomatically() {
    List<SourceFile> files =
        List.of(
            new SourceFile("a.html", "<p>A</p>".getBytes(StandardCharsets.UTF_8)),
            new SourceFile("b.html", "<p>B</p>".getBytes(StandardCharsets.UTF_8)));
    String operation = UUID.randomUUID().toString();
    ImportPlan plan = planner.plan(files);
    String uploaded = UUID.randomUUID().toString();
    when(assets.upload(anyString(), anyString(), anyString(), any()))
        .thenReturn(
            AssetView.builder()
                .id(uploaded)
                .fileName("a.html")
                .contentType("text/html")
                .size(8)
                .sha256(ImportPlanner.sha256("<p>A</p>".getBytes(StandardCharsets.UTF_8)))
                .createdAt(Instant.EPOCH)
                .build())
        .thenThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThatThrownBy(() -> importer.confirm("owner", files, plan.digest(), operation))
        .isInstanceOf(BusinessException.class);
    ImportOperation failed = transactions.get("owner", operation);
    assertThat(failed.state()).isEqualTo(ImportState.FAILED);
    assertThat(failed.uploadedAssetIds()).containsExactly(uploaded);
    assertThat(failed.documents()).isEmpty();
    verify(imports, never()).create(anyString(), anyList());
    assertThatThrownBy(() -> importer.confirm("owner", files, plan.digest(), operation))
        .isInstanceOf(BusinessException.class);
    verify(assets, times(2)).upload(anyString(), anyString(), anyString(), any());
  }

  @Test
  void importStateRejectsContradictoryReceiptsAndPreservesEveryConfirmedUpload() {
    ImportOperation started =
        ImportOperation.start("operation", "digest", List.of(), Instant.EPOCH);
    ImportOperation progress = started.progress(List.of("asset-a", "asset-b"));
    ImportOperation reduced = progress.progress(List.of("asset-b"));
    assertThat(reduced.uploadedAssetIds()).containsExactly("asset-a", "asset-b");
    ImportOperation failed = reduced.fail(List.of("asset-c"));
    assertThat(failed.uploadedAssetIds()).containsExactly("asset-a", "asset-b", "asset-c");
    assertThat(failed.documents()).isEmpty();
    List<ImportedDocument> documents = List.of(new ImportedDocument("page", "a.md", "标题"));
    ImportOperation completed = reduced.complete(List.of("asset-c"), documents);
    assertThat(completed.uploadedAssetIds()).containsExactly("asset-a", "asset-b", "asset-c");
    assertThat(completed.documents()).isEqualTo(documents);

    for (ImportOperation terminal : List.of(failed, completed)) {
      assertThatThrownBy(() -> terminal.progress(List.of("asset-d")))
          .isInstanceOf(BusinessException.class);
      assertThatThrownBy(() -> terminal.fail(List.of("asset-d")))
          .isInstanceOf(BusinessException.class);
      assertThatThrownBy(() -> terminal.complete(List.of(), documents))
          .isInstanceOf(BusinessException.class);
    }
    assertThatThrownBy(() -> started.complete(List.of(), List.of()))
        .isInstanceOf(BusinessException.class);
    for (ImportState state : List.of(ImportState.UPLOADING, ImportState.FAILED)) {
      assertThatThrownBy(
              () ->
                  new ImportOperation(
                      "operation", "digest", state, List.of(), documents, List.of(), Instant.EPOCH))
          .isInstanceOf(BusinessException.class);
    }
  }

  @Test
  void receiptJsonKeepsTheSevenFieldWireSchemaAndStableLowercaseStateCodes() {
    ImportOperation started =
        ImportOperation.start(
            "operation",
            "digest",
            List.of(new ImportPlan.Warning("a.md", "format_loss", "格式损失")),
            Instant.EPOCH);
    ImportOperation progress = started.progress(List.of("asset"));
    List<ImportedDocument> documents = List.of(new ImportedDocument("page", "a.md", "标题"));
    for (ImportOperation operation :
        List.of(progress, progress.fail(List.of()), progress.complete(List.of(), documents))) {
      String json = JsonUtils.toJson(ImportReceipt.from(operation));
      Map<?, ?> wire = JsonUtils.fromJson(json, Map.class);
      assertThat(wire.keySet())
          .isEqualTo(
              Set.of(
                  "operationId",
                  "digest",
                  "state",
                  "uploadedAssetIds",
                  "documents",
                  "warnings",
                  "createdAt"));
      assertThat(wire.get("state")).isEqualTo(operation.state().getCode());
      assertThat(wire.get("createdAt")).isEqualTo("1970-01-01T00:00:00Z");
      assertThat(JsonUtils.fromJson(json, ImportReceipt.class).toOperation()).isEqualTo(operation);
      assertThat(json).doesNotContain("UPLOADING", "FAILED", "COMPLETED");
    }
    String invalid = JsonUtils.toJson(ImportReceipt.from(started)).replace("uploading", "unknown");
    assertThatThrownBy(() -> JsonUtils.fromJson(invalid, ImportReceipt.class).toOperation())
        .isInstanceOf(BusinessException.class);
    assertThat(ImportState.values()).extracting(ImportState::getCode).doesNotHaveDuplicates();
    assertThat(ImportState.values()).allSatisfy(state -> assertThat(state.getDesc()).isNotBlank());
  }

  @Test
  void exportNativeAuthorityImportsLosslesslyWithoutReadingUnreferencedBytes() {
    DocumentContent content =
        new DocumentContent(
            4,
            TiptapNodes.node(
                "doc",
                null,
                null,
                List.of(
                    TiptapNodes.node(
                        "paragraph",
                        Map.of("blockId", "source"),
                        null,
                        List.of(TiptapNodes.node("text", null, "正文", null, null)),
                        null)),
                null));
    String id = UUID.randomUUID().toString();
    KnowledgeApi.DocumentSnapshot document =
        KnowledgeApi.DocumentSnapshot.builder()
            .id(id)
            .title("标题")
            .content(content)
            .revision(7)
            .updatedAt(Instant.EPOCH)
            .tags(List.of(new KnowledgeApi.TagReference("tag", "标签")))
            .build();
    KnowledgeExportService exports = mock(KnowledgeExportService.class);
    when(exports.read("owner", List.of(id), false))
        .thenReturn(List.of(new ExportDocument(document, null, 0, List.of())));
    when(knowledge.renderMarkdown(content))
        .thenReturn(new KnowledgeApi.MarkdownText("正文\n", List.of()));
    byte[] exported =
        new WorkspaceExporter(knowledge, exports, assets).export("owner", List.of(id), false);
    Map<String, byte[]> entries = ZipArchives.read(exported);
    assertThat(entries)
        .containsKeys("manifest.json", "README.md", "warnings.json", "documents/" + id + ".md");
    assertThat(new String(entries.get("README.md"), StandardCharsets.UTF_8))
        .contains("DontsApp 离线导出");
    ImportPlan imported = planner.plan(List.of(new SourceFile("export.zip", exported)));
    assertThat(imported.documents()).hasSize(1);
    assertThat(imported.documents().getFirst().content().plainText())
        .isEqualTo(content.plainText());
    assertThat(imported.documents().getFirst().tags()).containsExactly("标签");
    verify(assets, never()).read(anyString(), anyString());
  }
}
