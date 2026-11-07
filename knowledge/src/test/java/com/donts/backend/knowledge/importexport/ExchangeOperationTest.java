package com.donts.backend.knowledge.importexport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.importexport.ImportTransactions;
import com.donts.backend.knowledge.application.importexport.WorkspaceExporter;
import com.donts.backend.knowledge.application.importexport.WorkspaceImporter;
import com.donts.backend.knowledge.application.importexport.dto.ImportReceipt;
import com.donts.backend.knowledge.application.importexport.planning.ImportPlanner;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.importexport.model.ImportOperation;
import com.donts.backend.knowledge.domain.importexport.model.ImportOperation.ImportedDocument;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.ImportState;
import com.donts.backend.knowledge.domain.importexport.model.SourceFile;
import com.donts.backend.knowledge.domain.importexport.repository.ImportRepository;
import com.donts.backend.knowledge.infrastructure.importexport.archive.ZipArchives;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ExchangeOperationTest {
  /**
   * 知识模块只模拟外部公开调用，事务编排保持真实。
   */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /**
   * 私有附件外部端口。
   */
  private final AssetApi assets = mock(AssetApi.class);

  /**
   * 唯一模拟的操作持久化边界。
   */
  private final ImportRepository repository = mock(ImportRepository.class);

  /**
   * 记录实际写入状态以校验失败和幂等。
   */
  private final Map<String, ImportOperation> stored = new HashMap<>();

  /**
   * 真实预检规划。
   */
  private final ImportPlanner planner = new ImportPlanner(knowledge);

  /**
   * 显式数据库短事务实现。
   */
  private final ImportTransactions transactions =
      new ImportTransactions(repository, knowledge, Clock.fixed(Instant.EPOCH, ZoneOffset.UTC));

  /**
   * 真实上传与确认用例。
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
              return new AssetView(
                  UUID.randomUUID().toString(),
                  call.getArgument(1),
                  call.getArgument(2),
                  bytes.length,
                  ImportPlanner.sha256(bytes),
                  Instant.EPOCH);
            });
    ImportOperation result = importer.confirm("owner", files, plan.digest(), operation);
    ImportOperation replay = importer.confirm("owner", files, plan.digest(), operation);
    assertThat(result.state()).isEqualTo(ImportState.COMPLETED);
    assertThat(replay).isEqualTo(result);
    assertThat(result.documents()).hasSize(1);
    assertThat(result.uploadedAssetIds()).hasSize(1);
    verify(assets, times(1)).upload(anyString(), anyString(), anyString(), any());
    verify(knowledge, times(1)).importDocuments(anyString(), anyList());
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
            new AssetView(
                uploaded,
                "a.html",
                "text/html",
                8,
                ImportPlanner.sha256("<p>A</p>".getBytes(StandardCharsets.UTF_8)),
                Instant.EPOCH))
        .thenThrow(new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThatThrownBy(() -> importer.confirm("owner", files, plan.digest(), operation))
        .isInstanceOf(BusinessException.class);
    ImportOperation failed = transactions.get("owner", operation);
    assertThat(failed.state()).isEqualTo(ImportState.FAILED);
    assertThat(failed.uploadedAssetIds()).containsExactly(uploaded);
    assertThat(failed.documents()).isEmpty();
    verify(knowledge, never()).importDocuments(anyString(), anyList());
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
        new KnowledgeApi.DocumentSnapshot(
            id,
            "标题",
            content,
            7,
            Instant.EPOCH,
            List.of(new KnowledgeApi.TagReference("tag", "标签")));
    when(knowledge.readExportSnapshot("owner", List.of(id), false))
        .thenReturn(List.of(new KnowledgeApi.ExportDocument(document, null, 0)));
    when(knowledge.renderMarkdown(content))
        .thenReturn(new KnowledgeApi.MarkdownText("正文\n", List.of()));
    byte[] exported = new WorkspaceExporter(knowledge, assets).export("owner", List.of(id), false);
    Map<String, byte[]> entries = ZipArchives.read(exported);
    assertThat(entries)
        .containsKeys("manifest.json", "README.md", "warnings.json", "documents/" + id + ".md");
    ImportPlan imported = planner.plan(List.of(new SourceFile("export.zip", exported)));
    assertThat(imported.documents()).hasSize(1);
    assertThat(imported.documents().getFirst().content().plainText())
        .isEqualTo(content.plainText());
    assertThat(imported.documents().getFirst().tags()).containsExactly("标签");
    verify(assets, never()).read(anyString(), anyString());
  }
}
