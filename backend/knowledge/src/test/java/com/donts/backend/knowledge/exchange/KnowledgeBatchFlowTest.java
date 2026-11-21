package com.donts.backend.knowledge.exchange;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.content.DocumentAssetValidator;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeExportService;
import com.donts.backend.knowledge.application.exchange.batch.KnowledgeImportService;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.document.repository.DocumentRepository;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tag.repository.TagRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.domain.tree.repository.NavigationRepository;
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

  private static KnowledgeApi.ImportDocument input(
      String id, String parent, int position, List<String> tags) {
    return KnowledgeApi.ImportDocument.builder()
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
    String parent = UUID.randomUUID().toString();
    String child = UUID.randomUUID().toString();
    Tag reused = Tag.create("owner", "已有", clock.instant());
    when(tags.findOwnedByName("owner", "已有")).thenReturn(Optional.of(reused));
    List<KnowledgeApi.DocumentSnapshot> result =
        imports.create(
            "owner",
            List.of(input(parent, null, 0, List.of("已有")), input(child, parent, 0, List.of("已有"))));
    assertThat(result).hasSize(2);
    assertThat(result)
        .allSatisfy(
            page -> {
              assertThat(page.revision()).isEqualTo(1);
              assertThat(page.tags())
                  .extracting(KnowledgeApi.TagReference::id)
                  .containsExactly(reused.id());
            });
    ArgumentCaptor<Document> versions = ArgumentCaptor.forClass(Document.class);
    verify(documents, times(2)).appendVersion(versions.capture());
    assertThat(versions.getAllValues()).extracting(Document::id).containsExactly(parent, child);
    ArgumentCaptor<List<NavigationNode>> tree = ArgumentCaptor.captor();
    verify(navigation).saveOwned(eq("owner"), tree.capture());
    assertThat(tree.getValue()).contains(new NavigationNode(child, "导入", parent, 0));
    verify(tags, never()).insert(any());
  }

  @Test
  void restoresManualAttachmentCollectionWithinTheSameRevisionOneCreation() {
    String id = UUID.randomUUID().toString();
    String resource = UUID.randomUUID().toString();
    List<KnowledgeApi.DocumentSnapshot> result =
        imports.create(
            "owner",
            List.of(
                KnowledgeApi.ImportDocument.builder()
                    .id(id)
                    .title("附件页")
                    .content(content())
                    .parentId(null)
                    .position(0)
                    .tags(List.of())
                    .attachmentIds(List.of(resource))
                    .build()));
    assertThat(result.getFirst().revision()).isEqualTo(1);
    verify(manualAttachments).bindBatch("owner", Map.of(id, List.of(resource)));
    verify(documents).appendVersion(any());
  }

  @Test
  void rejectsEntireBatchBeforeAnyWritesForBadParentCycleOrSiblingPosition() {
    String a = UUID.randomUUID().toString();
    String b = UUID.randomUUID().toString();
    for (List<KnowledgeApi.ImportDocument> batch :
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
    when(assets.validateOwned("owner", second))
        .thenThrow(new BusinessException(com.donts.backend.common.error.ErrorCode.NOT_FOUND));
    assertThatThrownBy(
            () ->
                imports.create(
                    "owner",
                    List.of(
                        input(a, null, 0, List.of()),
                        KnowledgeApi.ImportDocument.builder()
                            .id(b)
                            .title("bad")
                            .content(second)
                            .parentId(null)
                            .position(1)
                            .tags(List.of())
                            .build())))
        .isInstanceOf(BusinessException.class);
    verify(documents, never()).insert(any());
    when(documents.findOwned("owner", a))
        .thenReturn(
            Optional.of(Document.createWithId(a, "owner", "existing", content(), clock.instant())));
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
    DocumentService service = new DocumentService(documents, clock, assets);
    KnowledgeExportService exports =
        new KnowledgeExportService(
            service, new TagService(tags, service, clock), navigation, attachmentProvider);
    assertThatThrownBy(() -> exports.read("owner", List.of("root"), true))
        .isInstanceOf(BusinessException.class);
    verify(documents, never()).findOwned(anyString(), anyString());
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
    when(documents.findOwned("owner", "child")).thenReturn(Optional.of(child));
    when(documents.existsActiveOwned("owner", "child")).thenReturn(true);
    when(manualAttachments.listIds("owner", "child")).thenReturn(List.of("manual"));
    when(tags.listDocumentTags("owner", "child"))
        .thenReturn(List.of(Tag.create("owner", "标签", clock.instant())));
    DocumentService service = new DocumentService(documents, clock, assets);
    KnowledgeExportService exports =
        new KnowledgeExportService(
            service, new TagService(tags, service, clock), navigation, attachmentProvider);
    List<KnowledgeApi.ExportDocument> result = exports.read("owner", List.of("child"), false);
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
}
