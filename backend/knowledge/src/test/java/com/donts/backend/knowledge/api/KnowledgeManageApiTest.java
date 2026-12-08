package com.donts.backend.knowledge.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.dto.AttachmentView;
import com.donts.backend.knowledge.api.dto.BacklinkView;
import com.donts.backend.knowledge.api.dto.DocumentMutationResult;
import com.donts.backend.knowledge.api.dto.FavoriteStateView;
import com.donts.backend.knowledge.api.dto.NavigationStateView;
import com.donts.backend.knowledge.api.dto.OutboundLinkView;
import com.donts.backend.knowledge.api.dto.TagView;
import com.donts.backend.knowledge.api.dto.TrashPageView;
import com.donts.backend.knowledge.api.dto.TreeNodeView;
import com.donts.backend.knowledge.api.dto.VersionDetailView;
import com.donts.backend.knowledge.api.dto.VersionEntryView;
import com.donts.backend.knowledge.api.dto.VersionPageView;
import com.donts.backend.knowledge.application.KnowledgeManageFacade;
import com.donts.backend.knowledge.application.attachment.DocumentAttachmentService;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.application.exchange.port.MarkdownCodec;
import com.donts.backend.knowledge.application.history.HistoryPage;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.application.navigation.NavigationService;
import com.donts.backend.knowledge.application.navigationstate.NavigationStateService;
import com.donts.backend.knowledge.application.reference.ReferenceService;
import com.donts.backend.knowledge.application.tag.TagService;
import com.donts.backend.knowledge.application.trash.TrashService;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.history.model.DocumentVersion;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationItem;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.trash.model.TrashSummary;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import java.lang.reflect.Method;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class KnowledgeManageApiTest {
  private static final String OWNER = "00000000-0000-4000-8000-000000000011";
  private static final String DOC_ID = "00000000-0000-4000-8000-000000000101";
  private static final String PARENT_ID = "00000000-0000-4000-8000-000000000102";
  private static final String TAG_ID = "00000000-0000-4000-8000-000000000201";
  private static final String ASSET_ID = "00000000-0000-4000-8000-000000000301";
  private static final Instant NOW = Instant.parse("2026-12-09T01:00:00Z");

  private NavigationService navigation;
  private NavigationStateService navigationState;
  private TagService tags;
  private ReferenceService references;
  private HistoryService history;
  private TrashService trash;
  private MarkdownCodec markdown;
  private DocumentAttachmentService attachments;
  private KnowledgeManageApi api;

  @BeforeEach
  void setUp() {
    navigation = mock(NavigationService.class);
    navigationState = mock(NavigationStateService.class);
    tags = mock(TagService.class);
    references = mock(ReferenceService.class);
    history = mock(HistoryService.class);
    trash = mock(TrashService.class);
    markdown = mock(MarkdownCodec.class);
    attachments = mock(DocumentAttachmentService.class);

    StaticListableBeanFactory factory = new StaticListableBeanFactory();
    factory.addBean("documentAttachmentService", attachments);
    api =
        new KnowledgeManageFacade(
            navigation,
            navigationState,
            tags,
            references,
            history,
            trash,
            markdown,
            factory.getBeanProvider(DocumentAttachmentService.class));
  }

  @Test
  void delegatesAllReadMethodsWithOwnerScope() {
    when(navigation.list(OWNER)).thenReturn(List.of(new NavigationNode(DOC_ID, "首页", null, 0)));
    List<TreeNodeView> tree = api.tree(OWNER);
    assertThat(tree).containsExactly(new TreeNodeView(DOC_ID, "首页", null, 0));

    Tag tag = new Tag(TAG_ID, OWNER, "设计", NOW);
    when(tags.list(OWNER, 20)).thenReturn(List.of(tag));
    assertThat(api.listTags(OWNER, 20)).containsExactly(new TagView(TAG_ID, "设计", NOW));

    when(tags.listDocumentTags(OWNER, DOC_ID)).thenReturn(List.of(tag));
    assertThat(api.documentTags(OWNER, DOC_ID)).containsExactly(new TagView(TAG_ID, "设计", NOW));

    when(references.backlinks(OWNER, DOC_ID, 50))
        .thenReturn(List.of(new Backlink(PARENT_ID, "父页", "引用片段", "b1", "b2")));
    assertThat(api.backlinks(OWNER, DOC_ID, 50))
        .containsExactly(new BacklinkView(PARENT_ID, "父页", "引用片段", "b1", "b2"));

    when(references.outbound(OWNER, DOC_ID))
        .thenReturn(List.of(new DocumentLink("b1", PARENT_ID, null, "出站片段")));
    assertThat(api.outboundLinks(OWNER, DOC_ID))
        .containsExactly(new OutboundLinkView("b1", PARENT_ID, null, "出站片段"));

    HistoryEntry entry = new HistoryEntry(2L, "修订二", NOW, 4, NOW, "里程碑");
    when(history.page(OWNER, DOC_ID, 10, null)).thenReturn(new HistoryPage(List.of(entry), "1"));
    VersionPageView versionPage = api.versions(OWNER, DOC_ID, 10, null);
    assertThat(versionPage.nextCursor()).isEqualTo("1");
    assertThat(versionPage.items()).hasSize(1);
    assertThat(versionPage.items().getFirst().summary()).isEqualTo("里程碑");

    DocumentContent content = sampleContent("版本正文内容");
    when(history.get(OWNER, DOC_ID, 2L))
        .thenReturn(new DocumentVersion(DOC_ID, 2L, "修订二", content, NOW));
    when(markdown.render(content)).thenReturn(new MarkdownExportResult("版本正文内容", List.of()));
    VersionDetailView detail = api.versionDetail(OWNER, DOC_ID, 2L);
    assertThat(detail.documentId()).isEqualTo(DOC_ID);
    assertThat(detail.revision()).isEqualTo(2L);
    assertThat(detail.blockCount()).isEqualTo(1);
    assertThat(detail.plainTextLength()).isEqualTo(6);
    assertThat(detail.markdown()).isEqualTo("版本正文内容");

    AssetView asset =
        AssetView.builder()
            .id(ASSET_ID)
            .fileName("spec.pdf")
            .contentType("application/pdf")
            .size(1024L)
            .sha256("a".repeat(64))
            .createdAt(NOW)
            .build();
    when(attachments.list(OWNER, DOC_ID)).thenReturn(List.of(asset));
    List<AttachmentView> listedAssets = api.listAttachments(OWNER, DOC_ID);
    assertThat(listedAssets).hasSize(1);
    assertThat(listedAssets.getFirst().fileName()).isEqualTo("spec.pdf");

    NavigationItem navItem = new NavigationItem(DOC_ID, "首页", 2L, NOW, null, 0, NOW);
    when(navigationState.list(OWNER))
        .thenReturn(new NavigationSnapshot(List.of(navItem), List.of(navItem)));
    NavigationStateView nav = api.navigationState(OWNER);
    assertThat(nav.favorites()).hasSize(1);
    assertThat(nav.recent()).hasSize(1);

    when(trash.page(OWNER, 1, 20))
        .thenReturn(new PageResult<>(List.of(new TrashSummary(DOC_ID, "旧文档", 3L, NOW)), 1, 1, 20));
    TrashPageView trashPage = api.listTrash(OWNER, 1, 20);
    assertThat(trashPage.total()).isEqualTo(1);
    assertThat(trashPage.items().getFirst().revision()).isEqualTo(3L);
  }

  @Test
  void delegatesAllReversibleWriteMethodsWithOwnerScope() {
    when(navigation.move(OWNER, DOC_ID, PARENT_ID, 1))
        .thenReturn(List.of(new NavigationNode(DOC_ID, "子页", PARENT_ID, 1)));
    assertThat(api.move(OWNER, DOC_ID, PARENT_ID, 1))
        .containsExactly(new TreeNodeView(DOC_ID, "子页", PARENT_ID, 1));

    Tag created = new Tag(TAG_ID, OWNER, "新标签", NOW);
    when(tags.create(OWNER, "新标签")).thenReturn(created);
    assertThat(api.createTag(OWNER, "新标签")).isEqualTo(new TagView(TAG_ID, "新标签", NOW));

    Tag renamed = new Tag(TAG_ID, OWNER, "改名标签", NOW);
    when(tags.rename(OWNER, TAG_ID, "改名标签")).thenReturn(renamed);
    assertThat(api.renameTag(OWNER, TAG_ID, "改名标签")).isEqualTo(new TagView(TAG_ID, "改名标签", NOW));

    when(tags.replaceDocumentTags(OWNER, DOC_ID, List.of(TAG_ID))).thenReturn(List.of(renamed));
    assertThat(api.setDocumentTags(OWNER, DOC_ID, List.of(TAG_ID)))
        .containsExactly(new TagView(TAG_ID, "改名标签", NOW));

    HistoryEntry cp = new HistoryEntry(2L, "标题", NOW, 4, NOW, "发布前检查点");
    when(history.checkpoint(OWNER, DOC_ID, 2L, "发布前检查点")).thenReturn(cp);
    VersionEntryView checkpoint = api.createCheckpoint(OWNER, DOC_ID, 2L, "发布前检查点");
    assertThat(checkpoint.summary()).isEqualTo("发布前检查点");

    Document doc = new Document(DOC_ID, OWNER, "恢复标题", sampleContent("正文"), 3L, NOW, NOW);
    when(history.restore(OWNER, DOC_ID, 1L, 2L)).thenReturn(doc);
    DocumentMutationResult restoredVersion = api.restoreVersion(OWNER, DOC_ID, 1L, 2L);
    assertThat(restoredVersion).isEqualTo(new DocumentMutationResult(DOC_ID, "恢复标题", 3L, NOW));

    FavoriteStateView fav = api.setFavorite(OWNER, DOC_ID, true);
    verify(navigationState).favorite(OWNER, DOC_ID, true);
    assertThat(fav).isEqualTo(new FavoriteStateView(DOC_ID, true));

    when(trash.trash(OWNER, DOC_ID, 3L)).thenReturn(doc);
    assertThat(api.trashDocument(OWNER, DOC_ID, 3L).revision()).isEqualTo(3L);

    when(trash.restore(OWNER, DOC_ID, 4L)).thenReturn(doc);
    assertThat(api.restoreDocument(OWNER, DOC_ID, 4L).revision()).isEqualTo(3L);

    AssetView asset =
        AssetView.builder()
            .id(ASSET_ID)
            .fileName("diagram.png")
            .contentType("image/png")
            .size(512L)
            .sha256("b".repeat(64))
            .createdAt(NOW)
            .build();
    when(attachments.bind(OWNER, DOC_ID, ASSET_ID)).thenReturn(asset);
    assertThat(api.attachAsset(OWNER, DOC_ID, ASSET_ID).id()).isEqualTo(ASSET_ID);

    api.detachAsset(OWNER, DOC_ID, ASSET_ID);
    verify(attachments).unbind(OWNER, DOC_ID, ASSET_ID);
  }

  @Test
  void rejectsBlankOwnerAndHandlesDisabledAttachmentSubsystem() {
    assertThatThrownBy(() -> api.tree("  "))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    verifyNoInteractions(navigation);

    StaticListableBeanFactory emptyFactory = new StaticListableBeanFactory();
    KnowledgeManageApi withoutAssets =
        new KnowledgeManageFacade(
            navigation,
            navigationState,
            tags,
            references,
            history,
            trash,
            markdown,
            emptyFactory.getBeanProvider(DocumentAttachmentService.class));

    assertThatThrownBy(() -> withoutAssets.listAttachments(OWNER, DOC_ID))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThatThrownBy(() -> withoutAssets.attachAsset(OWNER, DOC_ID, ASSET_ID))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
    assertThatThrownBy(() -> withoutAssets.detachAsset(OWNER, DOC_ID, ASSET_ID))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.DEPENDENCY_UNAVAILABLE));
  }

  @Test
  void neverExposesPermanentDeleteOrEmptyTrashOrTagDeletion() {
    List<String> methodNames =
        Arrays.stream(KnowledgeManageApi.class.getMethods()).map(Method::getName).toList();
    assertThat(methodNames)
        .doesNotContain(
            "deletePermanently",
            "deleteDocument",
            "delete",
            "emptyTrash",
            "purgeTrash",
            "deleteTag",
            "hardDelete");
    assertThat(methodNames)
        .contains("trashDocument", "restoreDocument", "detachAsset", "restoreVersion");
  }

  private static DocumentContent sampleContent(String text) {
    ParagraphNode p =
        new ParagraphNode(
            new TextBlockAttributes(
                FieldValue.of("00000000-0000-4000-8000-000000000901"), FieldValue.absent()),
            null,
            List.of(new TextNode(text, List.of())),
            null);
    return new DocumentContent(4, new DocNode(List.of(p)));
  }
}
