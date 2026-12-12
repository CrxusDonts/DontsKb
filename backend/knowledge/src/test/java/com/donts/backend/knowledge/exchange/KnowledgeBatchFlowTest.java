package com.donts.backend.knowledge.exchange;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeExportService;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeImportService;
import com.donts.backend.knowledge.application.exchange.dto.ExportDocument;
import com.donts.backend.knowledge.application.exchange.dto.ImportDocument;
import com.donts.backend.knowledge.domain.attachment.model.DocumentAttachment;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.exchange.model.ExportPage;
import com.donts.backend.knowledge.domain.exchange.repository.ExportRepository;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tag.repository.TagRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
import com.donts.backend.knowledge.infrastructure.exchange.persistence.ExportMapper;
import com.donts.backend.knowledge.infrastructure.exchange.persistence.MybatisExports;
import com.donts.backend.knowledge.infrastructure.persistence.document.DocumentRow;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class KnowledgeBatchFlowTest {
  /**
   * 模拟文档读写。
   */
  private final DocumentRepository documents = mock(DocumentRepository.class);

  /**
   * 模拟页面树存储和账号锁。
   */
  private final NavigationRepository navigation = mock(NavigationRepository.class);

  /**
   * 模拟标签读写。
   */
  private final TagRepository tags = mock(TagRepository.class);

  /**
   * 模拟资源归属校验。
   */
  private final DocumentAssetValidator assets = mock(DocumentAssetValidator.class);

  /**
   * 固定批量导入时间。
   */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /**
   * 模拟可选附件服务的容器入口。
   */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<DocumentAttachmentService> attachmentProvider =
      mock(ObjectProvider.class);

  /**
   * 模拟手工附件服务，导出时只读取附件标识。
   */
  private final DocumentAttachmentService manualAttachments = mock(DocumentAttachmentService.class);

  /**
   * 被测批量导入服务。
   */
  private final KnowledgeImportService imports =
      new KnowledgeImportService(documents, navigation, tags, assets, clock, attachmentProvider);

  private static ImportDocument input(String id, String parent, int position, List<String> tags) {
    return ImportDocument.builder()
        .id(id)
        .title("导入")
        .content(content())
        .parentId(parent)
        .position(position)
        .tags(tags)
        .build();
  }

  private static DocumentContent content() {
    return new DocumentContent(
        4,
        TiptapNodes.node(
            "doc",
            null,
            null,
            List.of(
                TiptapNodes.node(
                    "paragraph",
                    Map.of("blockId", UUID.randomUUID().toString()),
                    null,
                    null,
                    null)),
            null));
  }

  @BeforeEach
  void setUp() {
    when(navigation.lockOwner("owner")).thenReturn(true);
    when(attachmentProvider.getIfAvailable()).thenReturn(manualAttachments);
    when(navigation.listOwned("owner", 10001)).thenReturn(List.of());
  }

  @Test
  void createsNewRevisionOneHistoryAndSingleTreeWithSharedTagIdentity() {
    when(navigation.listOwned("owner", 10001))
        .thenReturn(List.of(new NavigationEntry("stable", "已有页面", null, 0)));
    String parent = UUID.randomUUID().toString();
    String child = UUID.randomUUID().toString();
    imports.create(
        "owner",
        List.of(input(parent, null, 0, List.of("已有")), input(child, parent, 0, List.of("已有"))));
    verify(tags)
        .attachToNewDocuments(
            "owner", Map.of(parent, List.of("已有"), child, List.of("已有")), clock.instant());
    ArgumentCaptor<Document> versions = ArgumentCaptor.forClass(Document.class);
    verify(documents, times(2)).appendVersion(versions.capture());
    assertThat(versions.getAllValues()).extracting(Document::id).containsExactly(parent, child);
    assertThat(versions.getAllValues()).extracting(Document::revision).containsExactly(1L, 1L);
    ArgumentCaptor<List<NavigationNode>> tree = ArgumentCaptor.captor();
    verify(navigation).saveOwned(eq("owner"), tree.capture());
    assertThat(tree.getValue())
        .containsExactly(
            new NavigationNode(parent, "导入", null, 1), new NavigationNode(child, "导入", parent, 0));
    verify(tags, never()).insert(any());
  }

  @Test
  void hundredPageImportDoesNotFetchExistingBodiesOrReplaceLinksOnePageAtATime() {
    List<ImportDocument> pages = new ArrayList<>();
    for (int index = 0; index < 100; index++) {
      pages.add(input(UUID.randomUUID().toString(), null, index, List.of("共享", "单页" + index)));
    }
    imports.create("owner", pages);
    verify(documents, times(100)).appendVersion(any());
    verify(documents).anyOwned(eq("owner"), argThat(ids -> ids.size() == 100));
    verify(assets).validateBatchOwned(eq("owner"), argThat(contents -> contents.size() == 100));
    verify(tags)
        .attachToNewDocuments(
            eq("owner"), argThat(tagsByPage -> tagsByPage.size() == 100), eq(clock.instant()));
    verify(documents, never()).findOwned(anyString(), anyString());
    verify(tags, never()).findOwnedByName(anyString(), anyString());
    verify(tags, never()).replaceDocumentTags(anyString(), anyString(), anyList());
  }

  @Test
  void restoresManualAttachmentCollectionWithinTheSameRevisionOneCreation() {
    String id = UUID.randomUUID().toString();
    String resource = UUID.randomUUID().toString();
    imports.create(
        "owner",
        List.of(
            ImportDocument.builder()
                .id(id)
                .title("附件页")
                .content(content())
                .parentId(null)
                .position(0)
                .tags(List.of())
                .attachmentIds(List.of(resource))
                .build()));
    verify(manualAttachments).bindBatch("owner", Map.of(id, List.of(resource)));
    verify(documents).appendVersion(any());
  }

  @Test
  void rejectsEntireBatchBeforeAnyWritesForBadParentCycleOrSiblingPosition() {
    String a = UUID.randomUUID().toString();
    String b = UUID.randomUUID().toString();
    for (List<ImportDocument> batch :
        List.of(
            List.of(input(a, b, 0, List.of()), input(b, a, 0, List.of())),
            List.of(input(a, "outside", 0, List.of())),
            List.of(input(a, null, 1, List.of())))) {
      assertThatThrownBy(() -> imports.create("owner", batch))
          .isInstanceOf(BusinessException.class);
    }
    verify(documents, never()).insert(any());
    verify(documents, never()).appendVersion(any());
    verify(navigation, never()).saveOwned(anyString(), anyList());
  }

  @Test
  void resourceFailureInLastPageNeverCreatesEarlierPagesAndExistingIdsNeverOverwrite() {
    String a = UUID.randomUUID().toString();
    String b = UUID.randomUUID().toString();
    DocumentContent second = content();
    when(assets.validateBatchOwned(eq("owner"), argThat(batch -> batch.contains(second))))
        .thenThrow(new BusinessException(com.donts.backend.common.error.ErrorCode.NOT_FOUND));
    assertThatThrownBy(
            () ->
                imports.create(
                    "owner",
                    List.of(
                        input(a, null, 0, List.of()),
                        ImportDocument.builder()
                            .id(b)
                            .title("bad")
                            .content(second)
                            .parentId(null)
                            .position(1)
                            .tags(List.of())
                            .build())))
        .isInstanceOf(BusinessException.class);
    verify(documents, never()).insert(any());
    when(documents.anyOwned("owner", Set.of(a))).thenReturn(true);
    assertThatThrownBy(() -> imports.create("owner", List.of(input(a, null, 0, List.of()))))
        .isInstanceOf(BusinessException.class);
    verify(documents, never()).update(any(), anyLong());
  }

  @Test
  void descendantsOverLimitRejectRatherThanExportingTruncatedSelection() {
    List<NavigationEntry> tree = new ArrayList<>();
    tree.add(new NavigationEntry("root", "root", null, 0));
    for (int i = 0; i < 100; i++) {
      tree.add(new NavigationEntry("child-" + i, "child", "root", i));
    }
    when(navigation.listOwned("owner", 10001)).thenReturn(tree);
    ExportRepository snapshots = mock(ExportRepository.class);
    KnowledgeExportService exports = new KnowledgeExportService(snapshots, navigation);
    assertThatThrownBy(() -> exports.read("owner", List.of("root"), true))
        .isInstanceOf(BusinessException.class);
    verifyNoInteractions(snapshots);
  }

  @Test
  void explicitSelectionExportsActiveSnapshotsAndDetachesUnselectedParent() {
    when(navigation.listOwned("owner", 10001))
        .thenReturn(
            List.of(
                new NavigationEntry("parent", "parent", null, 0),
                new NavigationEntry("child", "child", "parent", 0)));
    Document child =
        new Document("child", "owner", "child", content(), 3, clock.instant(), clock.instant());
    ExportRepository snapshots = mock(ExportRepository.class);
    Tag tag = Tag.create("owner", "标签", clock.instant());
    ExportPage page = new ExportPage(child, List.of(tag), List.of("manual"));
    when(snapshots.readOwned("owner", Set.of("child"))).thenReturn(Map.of("child", page));
    KnowledgeExportService exports = new KnowledgeExportService(snapshots, navigation);
    List<ExportDocument> result = exports.read("owner", List.of("child"), false);
    assertThat(result).hasSize(1);
    assertThat(result.getFirst().parentId()).isNull();
    assertThat(result.getFirst().attachmentIds()).containsExactly("manual");
    assertThat(result.getFirst().document().revision()).isEqualTo(3);
    assertThat(result.getFirst().document().tags())
        .extracting(KnowledgeApi.TagReference::name)
        .containsExactly("标签");
    assertThatThrownBy(() -> exports.read("owner", List.of("foreign"), false))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void exportsOneHundredPagesInTreeOrderWithThreeBatchedReadsAfterSelection() {
    List<NavigationEntry> tree = new ArrayList<>();
    Set<String> ids = new HashSet<>();
    List<DocumentRow> rows = new ArrayList<>();
    String json = JsonUtils.toJson(content());
    String parent = null;
    for (int i = 0; i < 100; ++i) {
      String id = "page-" + i;
      ids.add(id);
      tree.add(new NavigationEntry(id, id, parent, 0));
      DocumentRow row = new DocumentRow();
      row.setId(id);
      row.setTitle(id);
      row.setOwnerId("owner");
      row.setContentJson(json);
      row.setRevision(1);
      row.setCreatedAt(clock.instant());
      row.setUpdatedAt(clock.instant());
      rows.add(row);
      parent = id;
    }
    when(navigation.listOwned("owner", 10001)).thenReturn(tree.reversed());
    ExportMapper mapper = mock(ExportMapper.class);
    when(mapper.documents("owner", ids)).thenReturn(rows.reversed());
    when(mapper.tags("owner", ids))
        .thenReturn(List.of(new ExportMapper.TagRow("page-2", "tag", "标签", clock.instant())));
    when(mapper.attachments("owner", ids, 101))
        .thenReturn(
            List.of(
                new DocumentAttachment("owner", "page-0", "first", clock.instant()),
                new DocumentAttachment("owner", "page-0", "second", clock.instant())));
    KnowledgeExportService service =
        new KnowledgeExportService(new MybatisExports(mapper), navigation);
    List<ExportDocument> results = service.read("owner", List.of("page-0", "page-1"), true);

    assertThat(results)
        .extracting(item -> item.document().id())
        .containsExactlyElementsOf(tree.stream().map(NavigationEntry::id).toList());
    assertThat(results.getFirst().attachmentIds()).containsExactly("first", "second");
    assertThat(results.getFirst().document().tags()).isEmpty();
    assertThat(results.get(2).attachmentIds()).isEmpty();
    assertThat(results.get(2).document().tags())
        .extracting(KnowledgeApi.TagReference::name)
        .containsExactly("标签");
    verify(mapper).documents("owner", ids);
    verify(mapper).tags("owner", ids);
    verify(mapper).attachments("owner", ids, 101);
    verifyNoMoreInteractions(mapper);
  }

  @Test
  void incompleteBatchFailsInsteadOfProducingASilentPartialArchive() {
    when(navigation.listOwned("owner", 10001))
        .thenReturn(List.of(new NavigationEntry("a", "页面", null, 0)));
    ExportRepository snapshots = mock(ExportRepository.class);
    KnowledgeExportService service = new KnowledgeExportService(snapshots, navigation);
    when(snapshots.readOwned("owner", Set.of("a"))).thenReturn(Map.of());
    assertThatThrownBy(() -> service.read("owner", List.of("a"), false))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void exportRejectsOverflowingAttachmentListWithoutTruncation() {
    Document document = Document.create("owner", "页面", content(), clock.instant());
    List<String> ids = Collections.nCopies(DocumentAttachment.MAX_ATTACHMENTS + 1, "asset");
    assertThatThrownBy(() -> new ExportPage(document, List.of(), ids))
        .isInstanceOf(BusinessException.class);
  }
}
