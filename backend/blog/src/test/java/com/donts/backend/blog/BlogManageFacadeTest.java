package com.donts.backend.blog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.blog.api.BlogManageApi.BlogTagView;
import com.donts.backend.blog.api.BlogManageApi.CreateShareCommand;
import com.donts.backend.blog.api.BlogManageApi.PostDetail;
import com.donts.backend.blog.api.BlogManageApi.PostSummary;
import com.donts.backend.blog.api.BlogManageApi.PublishCommand;
import com.donts.backend.blog.api.BlogManageApi.PublishResult;
import com.donts.backend.blog.api.BlogManageApi.ShareSummary;
import com.donts.backend.blog.api.BlogManageApi.TagSummary;
import com.donts.backend.blog.api.BlogManageApi.UnpublishCommand;
import com.donts.backend.blog.api.BlogManageApi.UpdateMetaCommand;
import com.donts.backend.blog.application.BlogManageFacade;
import com.donts.backend.blog.application.DraftService;
import com.donts.backend.blog.application.PreviewService;
import com.donts.backend.blog.application.PublicationService;
import com.donts.backend.blog.application.SiteService;
import com.donts.backend.blog.application.dto.SourceView;
import com.donts.backend.blog.application.share.DocumentShareService;
import com.donts.backend.blog.application.share.dto.DocumentShareItem;
import com.donts.backend.blog.application.share.dto.DocumentShareView;
import com.donts.backend.blog.application.share.dto.ShareExpirationPolicy;
import com.donts.backend.blog.application.tag.PublishingTagService;
import com.donts.backend.blog.domain.model.PostMetadata;
import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.PublicationReceipt;
import com.donts.backend.blog.domain.model.PublicationSnapshot;
import com.donts.backend.blog.domain.model.SiteConfig;
import com.donts.backend.blog.domain.model.SiteRecord;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.tag.model.ManagementTag;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class BlogManageFacadeTest {
  private static final String OWNER = "owner-1";
  private static final String DOC_ID = "11111111-1111-4111-8111-111111111111";
  private static final String POST_ID = "22222222-2222-4222-8222-222222222222";
  private static final String SITE_ID = "33333333-3333-4333-8333-333333333333";
  private static final String COVER_ID = "44444444-4444-4444-8444-444444444444";
  private static final String OP_ID = "55555555-5555-4555-8555-555555555555";
  private static final Instant NOW = Instant.parse("2026-12-09T02:00:00Z");

  private final SiteService siteService = mock(SiteService.class);
  private final DraftService draftService = mock(DraftService.class);
  private final PreviewService previewService = mock(PreviewService.class);
  private final PublicationService publicationService = mock(PublicationService.class);
  private final PublishingTagService tagService = mock(PublishingTagService.class);
  private final DocumentShareService shareService = mock(DocumentShareService.class);
  private final PublishingRepository store = mock(PublishingRepository.class);
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  private final BlogManageFacade facade =
      new BlogManageFacade(
          siteService,
          draftService,
          previewService,
          publicationService,
          tagService,
          shareService,
          store,
          knowledge);

  @Test
  void listPostsMapsAllStatusesAndPublicPath() {
    PostRecord published =
        new PostRecord(
            POST_ID,
            OWNER,
            SITE_ID,
            DOC_ID,
            3L,
            metadata("已发布文章", "hello-world", List.of(new BlogTag("Java", "java"))),
            "ver-1",
            "hello-world",
            NOW);
    PostRecord draft =
        new PostRecord(
            "post-draft",
            OWNER,
            SITE_ID,
            "doc-draft",
            1L,
            metadata("草稿文章", "draft-post", List.of()),
            null,
            null,
            null);
    PostRecord withdrawn =
        new PostRecord(
            "post-withdrawn",
            OWNER,
            SITE_ID,
            "doc-withdrawn",
            4L,
            metadata("撤回文章", "old-post", List.of()),
            null,
            "old-post",
            NOW);
    when(draftService.posts(OWNER, "", "", "", 1, 20))
        .thenReturn(new PageResult<>(List.of(published, draft, withdrawn), 3L, 1, 20));
    when(siteService.site(OWNER)).thenReturn(site("myblog", "site-ver-1"));

    PageResult<PostSummary> result = facade.listPosts(OWNER, null, null, null, 1, 20);

    assertThat(result.total()).isEqualTo(3L);
    assertThat(result.items()).hasSize(3);
    assertThat(result.items().get(0).status()).isEqualTo("published");
    assertThat(result.items().get(0).publicPath()).isEqualTo("/blog/myblog/hello-world");
    assertThat(result.items().get(0).tags()).containsExactly(new BlogTagView("Java", "java"));
    assertThat(result.items().get(1).status()).isEqualTo("unpublished");
    assertThat(result.items().get(1).publicPath()).isNull();
    assertThat(result.items().get(2).status()).isEqualTo("withdrawn");
    assertThat(result.items().get(2).publicPath()).isNull();
  }

  @Test
  void getPostReturnsDocumentStateWhenDraftMissing() {
    when(draftService.source(OWNER, DOC_ID)).thenReturn(new SourceView(null, 5L, "原始笔记", null));
    when(siteService.site(OWNER)).thenReturn(site("myblog", null));

    PostDetail detail = facade.getPost(OWNER, DOC_ID);

    assertThat(detail.documentId()).isEqualTo(DOC_ID);
    assertThat(detail.sourceTitle()).isEqualTo("原始笔记");
    assertThat(detail.sourceRevision()).isEqualTo(5L);
    assertThat(detail.siteConfigured()).isTrue();
    assertThat(detail.sitePublished()).isFalse();
    assertThat(detail.post()).isNull();
    assertThat(detail.downloadAssetIds()).isEmpty();
  }

  @Test
  void listTagsDelegatesAndMapsSummaries() {
    when(tagService.list(OWNER, "java", 1, 20))
        .thenReturn(
            new PageResult<>(
                List.of(new ManagementTag("Java", "java", List.of("Java", "java"), 4L)),
                1L,
                1,
                20));

    PageResult<TagSummary> tags = facade.listTags(OWNER, " java ", 1, 20);

    assertThat(tags.items())
        .containsExactly(new TagSummary("Java", "java", List.of("Java", "java"), 4L));
  }

  @Test
  void listSharesListsAllForOwnerOrSingleForDocument() {
    DocumentShareItem item =
        DocumentShareItem.builder()
            .id("share-1")
            .documentId(DOC_ID)
            .documentTitle("共享文档")
            .documentActive(true)
            .token("secret-token")
            .url("https://kb.example/s/secret-token")
            .enabled(true)
            .expired(false)
            .expiresAt(null)
            .revision(1L)
            .createdAt(NOW)
            .updatedAt(NOW)
            .build();
    when(shareService.list(OWNER)).thenReturn(List.of(item));

    List<ShareSummary> all = facade.listShares(OWNER, null);
    assertThat(all).hasSize(1);
    assertThat(all.getFirst().url()).isEqualTo("https://kb.example/s/secret-token");
    assertThat(all.getFirst().documentTitle()).isEqualTo("共享文档");

    DocumentShareView view =
        DocumentShareView.builder()
            .id("share-1")
            .documentId(DOC_ID)
            .token("secret-token")
            .url("https://kb.example/s/secret-token")
            .enabled(true)
            .expired(false)
            .expiresAt(null)
            .revision(1L)
            .createdAt(NOW)
            .updatedAt(NOW)
            .build();
    when(shareService.get(OWNER, DOC_ID)).thenReturn(Optional.of(view));
    when(knowledge.listOwnedDocuments(OWNER, List.of(DOC_ID)))
        .thenReturn(List.of(new DocumentReference(DOC_ID, "共享文档", 1L, false)));

    List<ShareSummary> single = facade.listShares(OWNER, DOC_ID);
    assertThat(single).hasSize(1);
    assertThat(single.getFirst().documentActive()).isTrue();
    verify(shareService).get(OWNER, DOC_ID);
  }

  @Test
  void publishNewPostSavesDraftPreparesPreviewAndPublishesAtomically() {
    when(draftService.source(OWNER, DOC_ID)).thenReturn(new SourceView(null, 7L, "默认标题", null));
    when(tagService.list(OWNER, "人工智能", 1, 50))
        .thenReturn(
            new PageResult<>(
                List.of(new ManagementTag("人工智能", "ai", List.of("人工智能"), 2L)), 1L, 1, 50));
    when(tagService.list(OWNER, "Spring Boot", 1, 50))
        .thenReturn(new PageResult<>(List.of(), 0L, 1, 50));

    PostMetadata expectedMeta =
        new PostMetadata(
            "默认标题",
            "first-post",
            "一段摘要",
            List.of(new BlogTag("人工智能", "ai"), new BlogTag("Spring Boot", "spring-boot")),
            true,
            COVER_ID,
            List.of());
    PostRecord savedDraft =
        new PostRecord(POST_ID, OWNER, SITE_ID, DOC_ID, 1L, expectedMeta, null, null, null);
    when(draftService.saveDraft(eq(OWNER), eq(DOC_ID), eq(0L), any(PostMetadata.class)))
        .thenReturn(savedDraft);

    PublicationSnapshot preview = mock(PublicationSnapshot.class);
    when(preview.id()).thenReturn("preview-1");
    when(previewService.preparePost(OWNER, POST_ID, 1L, 7L)).thenReturn(preview);
    when(publicationService.publish(OWNER, "preview-1", OP_ID))
        .thenReturn(
            PublicationReceipt.published(
                POST_ID, 2L, "preview-1", 1L, "/blog/myblog/first-post", NOW));

    PublishCommand command =
        PublishCommand.builder()
            .documentId(DOC_ID)
            .slug("first-post")
            .summary("一段摘要")
            .tags(List.of(new BlogTagView("人工智能", null), new BlogTagView("Spring Boot", null)))
            .pinned(true)
            .coverAssetId(COVER_ID)
            .operationId(OP_ID)
            .build();
    PublishResult result = facade.publish(OWNER, command);

    ArgumentCaptor<PostMetadata> metaCaptor = ArgumentCaptor.forClass(PostMetadata.class);
    verify(draftService).saveDraft(eq(OWNER), eq(DOC_ID), eq(0L), metaCaptor.capture());
    assertThat(metaCaptor.getValue()).isEqualTo(expectedMeta);
    assertThat(result.postId()).isEqualTo(POST_ID);
    assertThat(result.status()).isEqualTo("published");
    assertThat(result.publicPath()).isEqualTo("/blog/myblog/first-post");
    assertThat(result.version()).isEqualTo(1L);
  }

  @Test
  void republishWithoutMetadataChangesSkipsDraftSave() {
    PostMetadata existingMeta = metadata("原公开标题", "stable-slug", List.of());
    PostRecord existing =
        new PostRecord(
            POST_ID, OWNER, SITE_ID, DOC_ID, 4L, existingMeta, "ver-1", "stable-slug", NOW);
    when(draftService.source(OWNER, DOC_ID)).thenReturn(new SourceView(existing, 9L, "新源标题", 7L));

    PublicationSnapshot preview = mock(PublicationSnapshot.class);
    when(preview.id()).thenReturn("preview-2");
    when(previewService.preparePost(OWNER, POST_ID, 4L, 9L)).thenReturn(preview);
    when(publicationService.publish(OWNER, "preview-2", OP_ID))
        .thenReturn(
            PublicationReceipt.published(
                POST_ID, 5L, "preview-2", 2L, "/blog/myblog/stable-slug", NOW));

    PublishCommand command = PublishCommand.builder().documentId(DOC_ID).operationId(OP_ID).build();
    PublishResult result = facade.publish(OWNER, command);

    verify(draftService, never()).saveDraft(anyString(), anyString(), anyLong(), any());
    assertThat(result.revision()).isEqualTo(5L);
    assertThat(result.version()).isEqualTo(2L);
    assertThat(result.slug()).isEqualTo("stable-slug");
  }

  @Test
  void publishRejectsMissingSlugForNewPostAndRevisionMismatch() {
    when(draftService.source(OWNER, DOC_ID)).thenReturn(new SourceView(null, 2L, "标题", null));

    PublishCommand missingSlug = PublishCommand.builder().documentId(DOC_ID).build();
    assertThatThrownBy(() -> facade.publish(OWNER, missingSlug))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);

    PublishCommand staleRev =
        PublishCommand.builder().documentId(DOC_ID).slug("ok-slug").baseRevision(3L).build();
    assertThatThrownBy(() -> facade.publish(OWNER, staleRev))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.REVISION_CONFLICT);
  }

  @Test
  void unpublishSupportsDocumentIdOrPostId() {
    PostRecord post =
        new PostRecord(
            POST_ID,
            OWNER,
            SITE_ID,
            DOC_ID,
            5L,
            metadata("公开文章", "my-post", List.of()),
            "ver-2",
            "my-post",
            NOW);
    when(store.postForSource(OWNER, DOC_ID)).thenReturn(Optional.of(post));
    when(publicationService.withdraw(OWNER, POST_ID, 5L, OP_ID))
        .thenReturn(PublicationReceipt.withdrawn(POST_ID, 6L, "ver-2", 2L));

    PublishResult result = facade.unpublish(OWNER, new UnpublishCommand(DOC_ID, null, null, OP_ID));

    assertThat(result.status()).isEqualTo("withdrawn");
    assertThat(result.revision()).isEqualTo(6L);
    assertThat(result.publicPath()).isNull();
    verify(publicationService).withdraw(OWNER, POST_ID, 5L, OP_ID);
  }

  @Test
  void unpublishRejectsEmptyIdentifiersAndMissingPost() {
    assertThatThrownBy(() -> facade.unpublish(OWNER, new UnpublishCommand(null, " ", null, null)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);

    when(store.post(OWNER, POST_ID)).thenReturn(Optional.empty());
    assertThatThrownBy(
            () -> facade.unpublish(OWNER, new UnpublishCommand(null, POST_ID, null, null)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.NOT_FOUND);
  }

  @Test
  void updateMetaMergesPartialFieldsAndClearsCover() {
    PostMetadata existingMeta =
        new PostMetadata(
            "旧标题",
            "fixed-slug",
            "旧摘要",
            List.of(new BlogTag("旧标签", "old-tag")),
            false,
            COVER_ID,
            List.of());
    PostRecord existing =
        new PostRecord(
            POST_ID, OWNER, SITE_ID, DOC_ID, 3L, existingMeta, "ver-1", "fixed-slug", NOW);
    when(draftService.source(OWNER, DOC_ID)).thenReturn(new SourceView(existing, 4L, "源标题", 4L));

    PostMetadata expected =
        new PostMetadata(
            "旧标题",
            "fixed-slug",
            "新摘要",
            List.of(new BlogTag("旧标签", "old-tag")),
            true,
            null,
            List.of());
    PostRecord saved =
        new PostRecord(POST_ID, OWNER, SITE_ID, DOC_ID, 4L, expected, "ver-1", "fixed-slug", NOW);
    when(draftService.saveDraft(OWNER, DOC_ID, 3L, expected)).thenReturn(saved);
    when(siteService.site(OWNER)).thenReturn(site("myblog", "site-ver"));

    UpdateMetaCommand command =
        UpdateMetaCommand.builder()
            .documentId(DOC_ID)
            .summary("新摘要")
            .pinned(true)
            .clearCover(true)
            .build();
    PostSummary summary = facade.updateMeta(OWNER, command);

    assertThat(summary.summary()).isEqualTo("新摘要");
    assertThat(summary.pinned()).isTrue();
    assertThat(summary.coverAssetId()).isNull();
    assertThat(summary.revision()).isEqualTo(4L);
    assertThat(summary.publicPath()).isEqualTo("/blog/myblog/fixed-slug");
  }

  @Test
  void updateMetaRejectsNoOpRequest() {
    UpdateMetaCommand empty = UpdateMetaCommand.builder().documentId(DOC_ID).build();
    assertThatThrownBy(() -> facade.updateMeta(OWNER, empty))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    verifyNoInteractions(draftService);
  }

  @Test
  void createShareSupportsNewWithExpiryAndExistingWithoutExpiry() {
    Instant expiry = NOW.plusSeconds(86400);
    DocumentShareView created =
        DocumentShareView.builder()
            .id("share-1")
            .documentId(DOC_ID)
            .token("tok-1")
            .url("https://kb.example/s/tok-1")
            .enabled(true)
            .expired(false)
            .expiresAt(expiry)
            .revision(1L)
            .createdAt(NOW)
            .updatedAt(NOW)
            .build();
    when(shareService.get(OWNER, DOC_ID)).thenReturn(Optional.empty());
    when(shareService.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.UNTIL, expiry, 0L))
        .thenReturn(created);
    when(knowledge.listOwnedDocuments(OWNER, List.of(DOC_ID)))
        .thenReturn(List.of(new DocumentReference(DOC_ID, "分享文档", 1L, false)));

    ShareSummary first = facade.createShare(OWNER, new CreateShareCommand(DOC_ID, expiry, null));
    assertThat(first.url()).isEqualTo("https://kb.example/s/tok-1");
    assertThat(first.expiresAt()).isEqualTo(expiry);

    DocumentShareView updated =
        DocumentShareView.builder()
            .id("share-1")
            .documentId(DOC_ID)
            .token("tok-1")
            .url("https://kb.example/s/tok-1")
            .enabled(true)
            .expired(false)
            .expiresAt(null)
            .revision(2L)
            .createdAt(NOW)
            .updatedAt(NOW)
            .build();
    when(shareService.get(OWNER, DOC_ID)).thenReturn(Optional.of(created));
    when(shareService.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.NEVER, null, 1L))
        .thenReturn(updated);

    ShareSummary second = facade.createShare(OWNER, new CreateShareCommand(DOC_ID, null, null));
    assertThat(second.revision()).isEqualTo(2L);
    assertThat(second.expiresAt()).isNull();
  }

  @Test
  void revokeShareDelegatesToOwnedDelete() {
    facade.revokeShare(OWNER, DOC_ID);
    verify(shareService).delete(OWNER, DOC_ID);

    assertThatThrownBy(() -> facade.revokeShare(" ", DOC_ID))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
  }

  private static PostMetadata metadata(String title, String slug, List<BlogTag> tags) {
    return new PostMetadata(title, slug, "摘要", tags, false, null, List.of());
  }

  private static SiteRecord site(String key, String currentVersionId) {
    SiteConfig config =
        new SiteConfig(
            key,
            "我的博客",
            "副标题",
            "作者",
            "简介",
            new DocumentContent(
                4, new DocNode(List.of(new ParagraphNode("p", List.of(new TextNode("关于", null)))))),
            null,
            List.of());
    return new SiteRecord(SITE_ID, OWNER, 1L, config, currentVersionId);
  }
}
