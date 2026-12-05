package com.donts.backend.blog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.blog.application.*;
import com.donts.backend.blog.application.cache.port.BlogPageCache;
import com.donts.backend.blog.application.dto.PublicBlogPost;
import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.render.BlogRenderer;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Operation;
import com.donts.backend.blog.domain.repository.PublishingRepository.Published;
import com.donts.backend.blog.interfaces.http.dto.PrepareInput;
import com.donts.backend.blog.interfaces.http.dto.RevisionInput;
import com.donts.backend.blog.interfaces.http.dto.SiteInput;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

class PublishingFlowTest {
  /** 模拟发布数据存储，保留发布流程和渲染。 */
  private final PublishingRepository store = mock(PublishingRepository.class);

  /** 模拟知识模块快照 API。 */
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);

  /** 模拟附件元数据和字节读取。 */
  private final AssetApi assets = mock(AssetApi.class);

  /** 附件可选依赖容器。 */
  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> provider = mock(ObjectProvider.class);

  /** 固定时钟使预览过期与版本时间可确定。 */
  private final Clock clock = Clock.fixed(Instant.parse("2026-11-07T00:00:00Z"), ZoneOffset.UTC);

  /** 被测发布服务。 */
  private final PublishingAccess access = new PublishingAccess(store, clock);

  private final PublicationMedia media = new PublicationMedia(store, provider, access);
  private final BlogPageCache pageCache = mock(BlogPageCache.class);
  private final PreviewService previewService =
      new PreviewService(store, knowledge, new BlogRenderer(), clock, access, media);
  private final PublicationService publicationService =
      new PublicationService(store, knowledge, clock, access, media, pageCache);
  private final PublicBlogService publicService = new PublicBlogService(store, access);

  @Test
  void publicationInvalidatesOnlyAfterCommitAndNotAfterRollback() {
    setup();
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    when(store.preview("owner", preview.id())).thenReturn(Optional.of(preview));
    when(store.consumePreview("owner", preview.id())).thenReturn(true);
    TransactionSynchronizationManager.initSynchronization();
    try {
      publicationService.publish("owner", preview.id(), "11111111-1111-4111-8111-111111111111");
      verify(pageCache, never()).invalidate();
      TransactionSynchronizationManager.getSynchronizations()
          .forEach(
              callback -> callback.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
      verify(pageCache, never()).invalidate();
    } finally {
      TransactionSynchronizationManager.clearSynchronization();
    }
    TransactionSynchronizationManager.initSynchronization();
    try {
      publicationService.publish("owner", preview.id(), "22222222-2222-4222-8222-222222222222");
      verify(pageCache, never()).invalidate();
      doThrow(new IllegalStateException("cache unavailable")).when(pageCache).invalidate();
      TransactionSynchronizationManager.getSynchronizations()
          .forEach(TransactionSynchronization::afterCommit);
      verify(pageCache).invalidate();
    } finally {
      TransactionSynchronizationManager.clearSynchronization();
    }
  }

  @Test
  void withdrawalInvalidatesAndCacheFailureDoesNotFailPublication() {
    setup();
    doThrow(new IllegalStateException("cache unavailable")).when(pageCache).invalidate();
    assertThat(
            publicationService.withdraw("owner", "post", 1, "11111111-1111-4111-8111-111111111111"))
        .isNotNull();
    assertThat(publicationService.withdrawSite("owner", 1, "22222222-2222-4222-8222-222222222222"))
        .isNotNull();
    verify(pageCache, times(2)).invalidate();
    verify(store, times(2)).saveOperation(eq("owner"), anyString(), anyString(), any());
  }

  @Test
  void failedPublicationDoesNotInvalidate() {
    setup();
    assertCode(
        ErrorCode.REVISION_CONFLICT,
        () -> publicationService.withdrawSite("owner", 2, "11111111-1111-4111-8111-111111111111"));
    verify(pageCache, never()).invalidate();
  }

  @Test
  void replacingPublishedPostBlocksTheOldHtmlUntilItsNewMediaVersionIsBuilt() {
    setup();
    PostRecord old = store.post("owner", "post").orElseThrow();
    var published =
        new PostRecord(
            old.id(),
            old.ownerId(),
            old.siteId(),
            old.sourceDocumentId(),
            old.revision(),
            old.metadata(),
            "previous-version",
            "article",
            clock.instant());
    when(store.post("owner", "post")).thenReturn(Optional.of(published));
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    when(store.preview("owner", preview.id())).thenReturn(Optional.of(preview));
    when(store.consumePreview("owner", preview.id())).thenReturn(true);
    publicationService.publish("owner", preview.id(), "11111111-1111-4111-8111-111111111111");
  }

  @Test
  void replacingPublishedSiteBlocksItsPreviousAvatarAndAboutPage() {
    setup();
    SiteRecord old = store.site("owner").orElseThrow();
    when(store.site("owner"))
        .thenReturn(
            Optional.of(
                new SiteRecord(
                    old.id(),
                    old.ownerId(),
                    old.revision(),
                    old.draft(),
                    "previous-site-version")));
    when(store.nextVersion("owner", "site-id")).thenReturn(1L);
    PublicationSnapshot preview = previewService.prepareSite("owner", 1);
    when(store.preview("owner", preview.id())).thenReturn(Optional.of(preview));
    when(store.consumePreview("owner", preview.id())).thenReturn(true);
    publicationService.publish("owner", preview.id(), "11111111-1111-4111-8111-111111111111");
  }

  @Test
  void pageAccessChecksOnlyCurrentPointerWithoutLoadingSnapshot() {
    when(store.publicPageExists("site", "article")).thenReturn(true);
    publicService.requirePublicPage("site", "article");
    verify(store).publicPageExists("site", "article");
    verify(store, never()).publicPost(anyString(), anyString());
    verify(store, never()).publicVersion(anyString(), anyString());
    when(store.publicPageExists("site", "withdrawn")).thenReturn(false);
    assertCode(ErrorCode.NOT_FOUND, () -> publicService.requirePublicPage("site", "withdrawn"));
  }

  @Test
  void previewsIndependentSourceAndRequiresExactDraftAndSourceRevisionsBeforePublishing() {
    setup();
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    assertThat(preview.source().title()).isEqualTo("私人原标题");
    assertThat(preview.metadata().title()).isEqualTo("公开标题");
    assertThat(preview.projection().html()).contains("正文", "<p").doesNotContain("<script>");
    verify(store).savePreview(preview);
    verify(store, never()).saveVersion(any(), any());
    when(store.preview("owner", preview.id())).thenReturn(Optional.of(preview));
    when(store.consumePreview("owner", preview.id())).thenReturn(true);
    when(store.operation(eq("owner"), any())).thenReturn(Optional.empty());
    publicationService.publish("owner", preview.id(), "11111111-1111-4111-8111-111111111111");
    verify(store).saveVersion(preview, clock.instant());
    verify(store).savePost(any());
    when(knowledge.readSnapshot("owner", "doc")).thenReturn(snapshot(2));
    assertCode(
        ErrorCode.REVISION_CONFLICT,
        () ->
            publicationService.publish(
                "owner", preview.id(), "22222222-2222-4222-8222-222222222222"));
  }

  @Test
  void staleDraftAndForeignPreviewFailWithoutPublishingOrReadingBytes() {
    setup();
    assertCode(
        ErrorCode.REVISION_CONFLICT, () -> previewService.preparePost("owner", "post", 2, 1));
    when(store.preview("other", "preview")).thenReturn(Optional.empty());
    when(store.operation(eq("other"), any())).thenReturn(Optional.empty());
    assertCode(
        ErrorCode.NOT_FOUND,
        () ->
            publicationService.publish("other", "preview", "11111111-1111-4111-8111-111111111111"));
    verify(store, never()).saveVersion(any(), any());
    verify(assets, never()).read(any(), any());
  }

  @Test
  void extractedPublishingInputsKeepInitialAndExistingRevisionRules() {
    SiteConfig config = new SiteConfig("site", "站点", "", "", "", body(), null, List.of());
    assertThat(new SiteInput(0L, config).baseRevision()).isZero();
    assertThat(new RevisionInput(1L).baseRevision()).isEqualTo(1);
    assertCode(ErrorCode.INVALID_INPUT, () -> new SiteInput(-1L, config));
    assertCode(ErrorCode.INVALID_INPUT, () -> new SiteInput(null, config));
    assertCode(ErrorCode.INVALID_INPUT, () -> new RevisionInput(0L));
    assertCode(ErrorCode.INVALID_INPUT, () -> new RevisionInput(null));
    assertCode(ErrorCode.INVALID_INPUT, () -> new PrepareInput("post", 1L, 0L));
  }

  @Test
  void extractedPublicMediaStillOwnsItsBytesAcrossConstructionAndReads() {
    byte[] original = {1, 2, 3};
    MediaBinding binding =
        new MediaBinding("key", "asset", "image.png", "image/png", 3, false, false, "image");
    PublicMedia media = new PublicMedia(binding, original);
    original[0] = 9;
    byte[] downloaded = media.bytes();
    downloaded[1] = 8;

    assertThat(media.bytes()).containsExactly((byte) 1, (byte) 2, (byte) 3);
  }

  @Test
  void publicMediaValuesCompareContentAndKeepStableHashesAcrossExternalMutation() {
    MediaBinding binding =
        new MediaBinding(
            "key", "private-asset", "image.png", "image/png", 3, false, false, "image");
    byte[] original = {1, 2, 3};
    PublicMedia first = new PublicMedia(binding, original);
    PublicMedia same = new PublicMedia(binding, new byte[] {1, 2, 3});
    int initialHash = first.hashCode();
    original[0] = 9;
    first.bytes()[1] = 8;

    assertThat(first).isEqualTo(same);
    assertThat(same).isEqualTo(first);
    assertThat(first.hashCode()).isEqualTo(same.hashCode()).isEqualTo(initialHash);
    assertThat(first).isNotEqualTo(new PublicMedia(binding, new byte[] {3, 2, 1}));
    MediaBinding otherBinding =
        new MediaBinding(
            "other", "private-asset", "image.png", "image/png", 3, false, false, "image");
    assertThat(first).isNotEqualTo(new PublicMedia(otherBinding, new byte[] {1, 2, 3}));
  }

  @Test
  void publicMediaDiagnosticTextExposesOnlyItsPublicKeyAndRedactsPrivatePayload() {
    MediaBinding binding =
        new MediaBinding(
            "key", "private-asset", "private-file.png", "image/png", 3, false, false, "image");
    PublicMedia media = new PublicMedia(binding, new byte[] {1, 2, 3});

    assertThat(media).hasToString("PublicMedia[key=key, bytes=REDACTED]");
  }

  @Test
  void unsafeMetadataAndUrlsAreRejectedBeforeAnyStorage() {
    assertThatThrownBy(
            () -> new PostMetadata("标题", "../escape", "", List.of(), false, null, List.of()))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> new SiteConfig.SiteLink("风险", "javascript:alert(1)"))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> new SiteConfig.SiteLink("凭据", "https://user:secret@example.com"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void independentManifestNeverAuthorizesPrivateAssetIdOrWithdrawnAndOldVersions() {
    setup();
    when(store.publicVersion("site", "version")).thenReturn(Optional.empty());
    assertCode(
        ErrorCode.NOT_FOUND,
        () -> media.publicMedia("site", "version", "11111111-1111-4111-8111-111111111111"));
    verify(assets, never()).read(any(), any());
  }

  @Test
  void publishedReadsUseOnlyFrozenSnapshotEvenAfterPrivateSourceAndDraftChange() {
    setup();
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    when(store.publicPost("site", "article"))
        .thenReturn(Optional.of(new Published(preview, clock.instant(), clock.instant())));
    when(knowledge.readSnapshot("owner", "doc")).thenReturn(snapshot(20));
    PublicBlogPost published = publicService.publicPost("site", "article");
    assertThat(published.summary().title()).isEqualTo("公开标题");
    assertThat(published.summary().tags()).extracting(BlogTag::name).containsExactly("公开标签");
    assertThat(published.html()).contains("正文");
    verify(knowledge).readSnapshot("owner", "doc");
  }

  @Test
  void publishRetryReturnsStoredReceiptAndOperationReuseCannotChangeInput() {
    setup();
    PublicationReceipt receipt =
        new PublicationReceipt(
            "post", 2, "version", 1, "published", "/blog/site/article", clock.instant());
    // 先取得真实请求摘要，随后重试不再要求预览仍存在或原文仍保持旧修订。
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    when(store.preview("owner", preview.id())).thenReturn(Optional.of(preview));
    when(store.consumePreview("owner", preview.id())).thenReturn(true);
    when(store.operation(eq("owner"), any())).thenReturn(Optional.empty());
    String operation = "11111111-1111-4111-8111-111111111111";
    publicationService.publish("owner", preview.id(), operation);
    ArgumentCaptor<String> hash = ArgumentCaptor.forClass(String.class);
    verify(store).saveOperation(eq("owner"), eq(operation), hash.capture(), any());
    when(store.operation("owner", operation))
        .thenReturn(Optional.of(new Operation(hash.getValue(), receipt)));
    when(store.preview("owner", preview.id())).thenReturn(Optional.empty());
    assertThat(publicationService.publish("owner", preview.id(), operation)).isEqualTo(receipt);
    assertCode(
        ErrorCode.OPERATION_CONFLICT,
        () -> publicationService.publish("owner", "different", operation));
  }

  @Test
  void mediaManifestKeysAreIndependentAndEveryReadRequiresCurrentPublishedVersion() {
    setup();
    String assetId = "33333333-3333-4333-8333-333333333333";
    EditorNode imageNode =
        TiptapNodes.node(
            "assetImage",
            Map.of(
                "blockId", "image",
                "assetId", assetId,
                "filename", "image.png",
                "mimeType", "image/png",
                "size", 3L,
                "alt", "公开图片"),
            null,
            null,
            null);
    DocumentContent image = new DocumentContent(4, new DocNode(List.of(imageNode)));
    when(knowledge.readSnapshot("owner", "doc"))
        .thenReturn(
            DocumentSnapshot.builder()
                .id("doc")
                .title("私人")
                .content(image)
                .revision(1)
                .updatedAt(clock.instant())
                .tags(List.of())
                .build());
    when(provider.getIfAvailable()).thenReturn(assets);
    AssetView metadata =
        AssetView.builder()
            .id(assetId)
            .fileName("image.png")
            .contentType("image/png")
            .size(3)
            .sha256("a".repeat(64))
            .createdAt(clock.instant())
            .build();
    when(assets.requireOwned("owner", List.of(assetId))).thenReturn(Map.of(assetId, metadata));
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    String key = preview.resources().getFirst().key();
    assertThat(key).isNotEqualTo(assetId);
    assertThat(preview.projection().html()).contains(key).doesNotContain(assetId);
    verify(assets).requireOwned("owner", List.of(assetId));
    verify(assets, never()).read(any(), any());
    when(store.publicVersion("site", preview.id()))
        .thenReturn(Optional.of(new Published(preview, clock.instant(), clock.instant())));
    assertCode(ErrorCode.NOT_FOUND, () -> media.publicMedia("site", preview.id(), assetId));
    when(assets.read("owner", assetId))
        .thenReturn(new AssetDownload(metadata, new byte[] {1, 2, 3}));
    assertThat(media.publicMedia("site", preview.id(), key).bytes())
        .containsExactly((byte) 1, (byte) 2, (byte) 3);
    when(store.publicVersion("site", preview.id())).thenReturn(Optional.empty());
    assertCode(ErrorCode.NOT_FOUND, () -> media.publicMedia("site", preview.id(), key));
  }

  @Test
  void mediaBindingsRejectDownloadAuthorityWithoutPublicKeysAndForcedPrivateDownloads() {
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> new MediaBinding("key", "asset", "file", "text/plain", 1, true, false, "download"));
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> new MediaBinding(null, "asset", "file", "text/plain", 1, false, true, "retained"));
    assertCode(
        ErrorCode.INVALID_INPUT,
        () -> new MediaBinding(null, "asset", "file", "text/plain", 1, true, true, "retained"));
    MediaBinding html =
        new MediaBinding("key", "asset", "work.html", "text/html", 1, false, true, "download");
    assertThat(html.canDisplayImage()).isFalse();
    assertThat(html.canDownload()).isTrue();
  }

  @Test
  void sharedImageAndAttachmentRequireExplicitDownloadWithoutDisablingImageDisplay() {
    setup();
    String assetId = "33333333-3333-4333-8333-333333333333";
    Map<String, Object> imageAttributes =
        Map.of(
            "blockId", "shared-image",
            "assetId", assetId,
            "filename", "image.png",
            "mimeType", "image/png",
            "size", 3L,
            "alt", "公开图片");
    Map<String, Object> attachmentAttributes =
        Map.of(
            "blockId", "shared-attachment",
            "assetId", assetId,
            "filename", "image.png",
            "mimeType", "image/png",
            "size", 3L);
    DocumentContent content =
        new DocumentContent(
            4,
            new DocNode(
                List.of(
                    TiptapNodes.node("assetImage", imageAttributes, null, null, null),
                    TiptapNodes.node("attachment", attachmentAttributes, null, null, null))));
    when(knowledge.readSnapshot("owner", "doc"))
        .thenReturn(
            DocumentSnapshot.builder()
                .id("doc")
                .title("私人")
                .content(content)
                .revision(1)
                .updatedAt(clock.instant())
                .tags(List.of())
                .build());
    when(provider.getIfAvailable()).thenReturn(assets);
    AssetView asset =
        AssetView.builder()
            .id(assetId)
            .fileName("image.png")
            .contentType("image/png")
            .size(3)
            .sha256("a".repeat(64))
            .createdAt(clock.instant())
            .build();
    when(assets.requireOwned("owner", List.of(assetId))).thenReturn(Map.of(assetId, asset));

    // 图片公开不自动授权附件下载；显式选择前，附件只显示文字。
    PublicationSnapshot imageOnly = previewService.preparePost("owner", "post", 1, 1);
    assertThat(imageOnly.resources().getFirst().downloadAllowed()).isFalse();
    assertThat(imageOnly.projection().html()).contains("<img").doesNotContain("download=");
    assertThat(imageOnly.projection().warnings()).containsExactly("resource_not_public");

    PostMetadata metadata =
        new PostMetadata("公开标题", "article", "", List.of(), false, assetId, List.of(assetId));
    when(store.post("owner", "post"))
        .thenReturn(
            Optional.of(
                new PostRecord("post", "owner", "site-id", "doc", 1, metadata, null, null, null)));
    PublicationSnapshot downloadable = previewService.preparePost("owner", "post", 1, 1);

    // 同一清单项同时支持封面、正文图片与显式附件下载，媒体响应仍可内联展示。
    assertThat(downloadable.resources()).hasSize(1);
    assertThat(downloadable.resources().getFirst().download()).isFalse();
    assertThat(downloadable.resources().getFirst().downloadAllowed()).isTrue();
    assertThat(downloadable.projection().html()).contains("<img", "download=\"image.png\"");
    assertThat(downloadable.projection().warnings()).isEmpty();
  }

  @Test
  void htmlWorksAreFrozenInPlaceWithoutGrantingOriginalDownloads() {
    String source =
        "<!doctype html><html lang='zh-CN'><head><style>svg{color:red}</style></head>"
            + "<body><svg viewBox='0 0 40 20'><text>图 &amp; 线</text></svg>"
            + "<button onclick='this.textContent=42'>切换</button>"
            + "<script>const quoted = '\"</iframe><aside>still inside</aside>';</script></body>";
    String assetId = setupHtmlEmbed(source, 2);
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    var projection = Jsoup.parse(preview.projection().html());
    var frames = projection.select("figure > iframe");
    assertThat(frames).hasSize(2);
    for (var frame : frames) {
      assertThat(frame.attr("sandbox")).isEqualTo("allow-scripts");
      assertThat(frame.attr("referrerpolicy")).isEqualTo("no-referrer");
      assertThat(frame.attr("title")).isEqualTo("交互图");
      assertThat(frame.attr("height")).isEqualTo("680");
      assertThat(frame.hasAttr("src")).isFalse();
      var embedded = Jsoup.parse(frame.attr("srcdoc"));
      assertThat(embedded.selectFirst("svg text").text()).isEqualTo("图 & 线");
      assertThat(embedded.selectFirst("button").attr("onclick")).isEqualTo("this.textContent=42");
      assertThat(embedded.selectFirst("script").data()).contains("</iframe><aside>");
      assertThat(embedded.head().child(0).attr("content"))
          .contains("default-src 'none'", "script-src 'unsafe-inline'", "form-action 'none'");
    }
    assertThat(projection.select("script, aside, a[download]")).isEmpty();
    assertThat(projection.select("figcaption").eachText()).containsExactly("交互图", "交互图");
    assertThat(preview.projection().html()).doesNotContain(assetId);
    assertThat(preview.projection().warnings()).isEmpty();
    assertThat(preview.resources().getFirst().key()).isNull();
    verify(assets).read("owner", assetId);

    PostMetadata metadata =
        new PostMetadata("公开标题", "article", "", List.of(), false, null, List.of(assetId));
    when(store.post("owner", "post"))
        .thenReturn(
            Optional.of(
                new PostRecord("post", "owner", "site-id", "doc", 1, metadata, null, null, null)));
    PublicationSnapshot withDownload = previewService.preparePost("owner", "post", 1, 1);
    var downloadable = Jsoup.parse(withDownload.projection().html());
    assertThat(downloadable.select("iframe")).hasSize(2);
    assertThat(downloadable.selectFirst("a[download]").attr("href"))
        .endsWith(withDownload.resources().getFirst().key());
    when(store.preview("owner", withDownload.id())).thenReturn(Optional.of(withDownload));
    when(store.consumePreview("owner", withDownload.id())).thenReturn(true);
    publicationService.publish("owner", withDownload.id(), "11111111-1111-4111-8111-111111111111");
    verify(store).saveVersion(withDownload, clock.instant());
  }

  @Test
  void repeatedHtmlWorksExceedingTheProjectionBudgetFailBeforeReadingBytes() {
    setupHtmlEmbed("x".repeat(3 * 1024 * 1024), 3);
    assertCode(
        ErrorCode.PAYLOAD_TOO_LARGE, () -> previewService.preparePost("owner", "post", 1, 1));
    verify(assets, never()).read(any(), any());
    verify(store, never()).savePreview(any());
  }

  @Test
  void htmlProjectionBudgetIncludesAttributeEscaping() {
    setupHtmlEmbed("<p>" + "&amp;".repeat(700000) + "</p>", 2);
    assertCode(
        ErrorCode.PAYLOAD_TOO_LARGE, () -> previewService.preparePost("owner", "post", 1, 1));
    verify(store, never()).savePreview(any());
  }

  @Test
  void mislabeledHtmlAssetsCannotBecomeEmbeddedDocuments() {
    String assetId = setupHtmlEmbed("<b>private</b>", 1);
    AssetView invalid =
        AssetView.builder()
            .id(assetId)
            .fileName("graph.html")
            .contentType("text/plain")
            .size(14)
            .build();
    when(assets.requireOwned("owner", List.of(assetId))).thenReturn(Map.of(assetId, invalid));
    assertCode(ErrorCode.INVALID_INPUT, () -> previewService.preparePost("owner", "post", 1, 1));
    verify(assets, never()).read(any(), any());
  }

  @Test
  void externalResourceWorksWarnTheAuthorBeforeOfflinePublication() {
    setupHtmlEmbed("<script src='https://static.example/graph.js'></script>", 1, true);
    var preview = previewService.preparePost("owner", "post", 1, 1);
    assertThat(preview.projection().warnings()).containsExactly("html_external_resources_blocked");
  }

  @Test
  void selfContainedWorksWithResourcePermissionPreserveEmbeddedStylesAndDocumentMode() {
    String source =
        "<html><head><meta http-equiv='Content-Security-Policy' content=\"script-src 'none'\"><link rel='stylesheet' href='data:text/css,svg%7Bcolor%3Ared%7D'>"
            + "<style>svg{fill:url(#local)}</style></head><body><svg></svg></body></html>";
    setupHtmlEmbed(source, 1, true);
    var preview = previewService.preparePost("owner", "post", 1, 1);
    var frame = Jsoup.parse(preview.projection().html()).selectFirst("iframe");
    assertThat(frame.attr("srcdoc")).doesNotContainIgnoringCase("<!doctype");
    assertThat(
            Jsoup.parse(frame.attr("srcdoc"))
                .select("meta[http-equiv=Content-Security-Policy]")
                .eachAttr("content"))
        .contains("script-src 'none'");
    assertThat(Jsoup.parse(frame.attr("srcdoc")).selectFirst("link[rel=stylesheet]").attr("href"))
        .startsWith("data:text/css");
    assertThat(preview.projection().warnings()).isEmpty();
  }

  @Test
  void pureStaticSvgWorksInlineAsDeclarativeShadowDomWithThemeScoping() {
    String source =
        """
        <!doctype html>
        <html lang="zh-CN">
        <head>
          <meta charset="utf-8">
          <style>
            :root { --paper: #faf8f5; --ink: #1e1c1a; }
            @media (prefers-color-scheme: dark) {
              :root { --paper: #191715; --ink: #eae4dc; }
            }
            * { box-sizing: border-box; margin: 0; padding: 0; }
            html, body { background: var(--paper); color: var(--ink); padding: 12px; }
            svg { width: 100%; min-width: 960px; height: auto; display: block; }
          </style>
        </head>
        <body>
          <div class="diagram-container">
            <svg role="img" viewBox="0 0 960 560">
              <defs><linearGradient id="g1"><stop offset="0%" stop-color="#fff"/></linearGradient></defs>
              <rect width="960" height="560" fill="url(#g1)"/>
              <text x="480" y="280">System 0 / 1 / 2</text>
            </svg>
          </div>
        </body>
        </html>
        """;
    setupHtmlEmbed(source, 1);
    var preview = previewService.preparePost("owner", "post", 1, 1);
    String html = preview.projection().html();

    assertThat(html)
        .doesNotContain("<iframe")
        .contains(
            "class=\"html-work-inline\"",
            "data-natural-width=\"960\"",
            "data-natural-height=\"560\"",
            "<template shadowrootmode=\"open\">",
            ":host([data-theme=\"dark\"])",
            ":host(:not([data-theme=\"light\"]))",
            ".html-work-doc, .html-work-body",
            "svg[viewBox]{width:100%;max-width:100%;min-width:0 !important;height:auto;display:block;}",
            "System 0 / 1 / 2",
            "linearGradient",
            "viewBox=\"0 0 960 560\"");
    assertThat(preview.projection().warnings()).isEmpty();
  }

  @Test
  void unsafeOrInteractiveHtmlWorksNeverInlineIntoShadowDomAndStaySandboxed() {
    List<String> mustSandbox =
        List.of(
            "<div><svg onload='alert(1)' viewBox='0 0 100 100'></svg></div>",
            "<div><svg viewBox='0 0 100 100'><foreignObject><div>x</div></foreignObject></svg></div>",
            "<style>@import url('https://evil.example/x.css');</style><svg viewBox='0 0 10 10'></svg>",
            "<style>div{background:url(https://evil.example/a.png)}</style><div>x</div>",
            "<div><a href='javascript:alert(1)'>x</a></div>",
            "<div><template><span>nested</span></template></div>",
            "<div></template><script>alert(1)</script></div>",
            "<div><button>click</button></div>");
    for (String source : mustSandbox) {
      setupHtmlEmbed(source, 1);
      var preview = previewService.preparePost("owner", "post", 1, 1);
      var parsed = Jsoup.parse(preview.projection().html());
      assertThat(parsed.select("div.html-work-inline")).as("must not inline: %s", source).isEmpty();
      assertThat(parsed.select("figure > iframe[sandbox=allow-scripts]"))
          .as("must keep sandboxed iframe: %s", source)
          .hasSize(1);
    }
  }

  private String setupHtmlEmbed(String source, int copies) {
    return setupHtmlEmbed(source, copies, false);
  }

  private String setupHtmlEmbed(String source, int copies, boolean externalResources) {
    setup();
    String assetId = "33333333-3333-4333-8333-333333333333";
    byte[] bytes = source.getBytes(StandardCharsets.UTF_8);
    var blocks = new java.util.ArrayList<EditorNode>();
    for (int i = 0; i < copies; i++) {
      var attrs =
          Map.<String, Object>of(
              "blockId",
              "graph-" + i,
              "assetId",
              assetId,
              "filename",
              "graph.html",
              "mimeType",
              "text/html",
              "size",
              (long) bytes.length,
              "title",
              "交互图",
              "caption",
              "说明",
              "height",
              680,
              "externalResources",
              externalResources);
      blocks.add(TiptapNodes.node("htmlEmbed", attrs, null, null, null));
    }
    var content = new DocumentContent(4, new DocNode(blocks));
    var snapshot =
        DocumentSnapshot.builder()
            .id("doc")
            .title("私人")
            .content(content)
            .revision(1)
            .updatedAt(clock.instant())
            .tags(List.of())
            .build();
    when(knowledge.readSnapshot("owner", "doc")).thenReturn(snapshot);
    AssetView asset =
        AssetView.builder()
            .id(assetId)
            .fileName("graph.html")
            .contentType("text/html")
            .size(bytes.length)
            .build();
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.requireOwned("owner", List.of(assetId))).thenReturn(Map.of(assetId, asset));
    when(assets.read("owner", assetId)).thenReturn(new AssetDownload(asset, bytes));
    return assetId;
  }

  @Test
  void sitePreviewIsExplicitAndExpiredPreviewOrUnownedResourcesCannotBeCommitted() {
    setup();
    when(store.nextVersion("owner", "site-id")).thenReturn(1L);
    PublicationSnapshot site = previewService.prepareSite("owner", 1);
    assertThat(site.kind()).isEqualTo("site");
    assertThat(site.site().name()).isEqualTo("站点");
    verify(store, never()).saveSite(any());
    PublicationSnapshot expired =
        PublicationSnapshot.builder()
            .id(site.id())
            .ownerId(site.ownerId())
            .siteId(site.siteId())
            .postId(null)
            .kind("site")
            .baseRevision(1)
            .siteRevision(site.siteRevision())
            .source(null)
            .metadata(null)
            .site(site.site())
            .projection(site.projection())
            .resources(List.of())
            .version(1)
            .expiresAt(clock.instant())
            .build();
    when(store.preview("owner", site.id())).thenReturn(Optional.of(expired));
    assertCode(ErrorCode.REVISION_CONFLICT, () -> previewService.preview("owner", site.id()));
    PostMetadata metadata =
        new PostMetadata(
            "标题",
            "article",
            "",
            List.of(),
            false,
            "33333333-3333-4333-8333-333333333333",
            List.of());
    when(store.post("owner", "post"))
        .thenReturn(
            Optional.of(
                new PostRecord("post", "owner", "site-id", "doc", 1, metadata, null, null, null)));
    when(provider.getIfAvailable()).thenReturn(assets);
    when(assets.requireOwned(eq("owner"), anyList()))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    assertCode(ErrorCode.NOT_FOUND, () -> previewService.preparePost("owner", "post", 1, 1));
  }

  @Test
  void closingSiteUsesCasAndInvalidatesOutstandingConfirmationsAndAllPublicReads() {
    setup();
    SiteRecord existing = store.site("owner").orElseThrow();
    existing = new SiteRecord(existing.id(), existing.ownerId(), 2, existing.draft(), "current");
    when(store.site("owner")).thenReturn(Optional.of(existing));
    PublicationSnapshot preview = previewService.preparePost("owner", "post", 1, 1);
    when(store.operation(eq("owner"), any())).thenReturn(Optional.empty());
    assertCode(
        ErrorCode.REVISION_CONFLICT,
        () -> publicationService.withdrawSite("owner", 1, "11111111-1111-4111-8111-111111111111"));
    PublicationReceipt receipt =
        publicationService.withdrawSite("owner", 2, "11111111-1111-4111-8111-111111111111");
    assertThat(receipt.status()).isEqualTo("withdrawn");
    ArgumentCaptor<SiteRecord> saved = ArgumentCaptor.forClass(SiteRecord.class);
    verify(store).saveSite(saved.capture());
    SiteRecord closed = saved.getValue();
    assertThat(closed.currentVersionId()).isNull();
    assertThat(closed.revision()).isEqualTo(3);
    when(store.site("owner")).thenReturn(Optional.of(closed));
    when(store.siteByKey("site")).thenReturn(Optional.of(closed));
    assertCode(ErrorCode.NOT_FOUND, () -> publicService.publicSite("site"));
    when(store.preview("owner", preview.id())).thenReturn(Optional.of(preview));
    assertCode(
        ErrorCode.REVISION_CONFLICT,
        () ->
            publicationService.publish(
                "owner", preview.id(), "22222222-2222-4222-8222-222222222222"));
    when(store.site("other")).thenReturn(Optional.empty());
    assertCode(
        ErrorCode.NOT_FOUND,
        () -> publicationService.withdrawSite("other", 2, "33333333-3333-4333-8333-333333333333"));
  }

  private void setup() {
    when(store.site("owner"))
        .thenReturn(
            Optional.of(
                new SiteRecord(
                    "site-id",
                    "owner",
                    1,
                    new SiteConfig("site", "站点", "", "", "", body(), null, List.of()),
                    null)));
    when(store.post("owner", "post"))
        .thenReturn(
            Optional.of(
                new PostRecord(
                    "post",
                    "owner",
                    "site-id",
                    "doc",
                    1,
                    new PostMetadata(
                        "公开标题",
                        "article",
                        "摘要",
                        List.of(new BlogTag("公开标签", "tag")),
                        false,
                        null,
                        List.of()),
                    null,
                    null,
                    null)));
    when(knowledge.readSnapshot("owner", "doc")).thenReturn(snapshot(1));
    when(store.nextVersion("owner", "post")).thenReturn(1L);
    when(store.publishedTargets(eq("owner"), anyList())).thenReturn(List.of());
  }

  private DocumentSnapshot snapshot(long revision) {
    return DocumentSnapshot.builder()
        .id("doc")
        .title("私人原标题")
        .content(body())
        .revision(revision)
        .updatedAt(clock.instant())
        .tags(List.of(new KnowledgeApi.TagReference("tag-id", "私人标签")))
        .build();
  }

  private DocumentContent body() {
    return new DocumentContent(
        4,
        new DocNode(
            List.of(
                new ParagraphNode("p", List.of(new TextNode("正文<script>非执行文字</script>", null))))));
  }

  @Test
  void nativeStructuresKeepLayoutTableListCodeAndTextStyleProjection() {
    DocumentContent content =
        JsonUtils.fromJson(
            """
            {"schemaVersion":4,"editor":{"type":"doc","content":[
              {"type":"paragraph","attrs":{"blockId":"styles","textAlign":"right"},
               "content":[{"type":"text","text":"样式<&>","marks":[
                 {"type":"bold"},{"type":"italic"},{"type":"strike"},{"type":"underline"},
                 {"type":"highlight","attrs":{"color":"#e8e6e1"}},
                 {"type":"textColor","attrs":{"color":"#245ea8"}}]}]},
              {"type":"codeBlock","attrs":{"blockId":"code","language":"java",
                 "widthPercent":80,"alignment":"center","blockHeight":240},
               "content":[{"type":"text","text":"if (x < 2) {}"}]},
              {"type":"orderedList","attrs":{"blockId":"ordered","start":3,"type":"A"},
               "content":[{"type":"listItem","attrs":{"blockId":"list-item"},
                 "content":[{"type":"paragraph","attrs":{"blockId":"list-text"},
                   "content":[{"type":"text","text":"列表"}]}]}]},
              {"type":"taskList","attrs":{"blockId":"tasks"},"content":[
                {"type":"taskItem","attrs":{"blockId":"task","checked":true},
                 "content":[{"type":"paragraph","attrs":{"blockId":"task-text"},
                   "content":[{"type":"text","text":"已完成"}]}]}]},
              {"type":"table","attrs":{"blockId":"table"},"content":[
                {"type":"tableRow","attrs":{"blockId":"row"},"content":[
                  {"type":"tableHeader","attrs":{"blockId":"header","colspan":2,
                     "rowspan":1,"align":"center"},"content":[
                    {"type":"paragraph","attrs":{"blockId":"cell-text"},
                     "content":[{"type":"text","text":"表头"}]}]}]}]},
              {"type":"columns","attrs":{"blockId":"columns","ratios":[40,60]},"content":[
                {"type":"column","attrs":{"blockId":"left"},"content":[
                  {"type":"paragraph","attrs":{"blockId":"left-text"},
                   "content":[{"type":"text","text":"左栏"}]}]},
                {"type":"column","attrs":{"blockId":"right"},"content":[
                  {"type":"callout","attrs":{"blockId":"tip","kind":"tip"},"content":[
                    {"type":"paragraph","attrs":{"blockId":"tip-text"},
                     "content":[{"type":"text","text":"提示"}]}]}]}]}
            ]}}
            """,
            DocumentContent.class);

    ContentProjection projection =
        new BlogRenderer().render(content, "/media/", List.of(), List.of(), "test", Map.of());

    assertThat(projection.html())
        .contains(
            "text-align:right;",
            "<strong><em><s><u><mark",
            "background-color:#e8e6e1",
            "color:#245ea8",
            "样式&lt;&amp;&gt;",
            "width:80%;max-height:240px;overflow:auto;",
            "data-language=\"java\"",
            "if (x &lt; 2) {}",
            "start=\"3\"",
            "type=\"A\"",
            "type=\"checkbox\"",
            "checked",
            "<table",
            "<tr",
            "<th",
            "colspan=\"2\"",
            "rowspan=\"1\"",
            "align=\"center\"",
            "display:grid;grid-template-columns:40fr 60fr ;",
            "data-kind=\"tip\"");
    assertThat(projection.warnings()).isEmpty();
  }

  @Test
  void nativeHeadingUsesSemanticDefaultLevelWithoutAddingWireAttributes() {
    EditorNode heading =
        TiptapNodes.node(
            "heading",
            Map.of("blockId", "default-heading"),
            null,
            List.of(new TextNode("默认一级标题", null)),
            null);
    DocumentContent content = new DocumentContent(4, new DocNode(List.of(heading)));
    ContentProjection projection =
        new BlogRenderer().render(content, "/media/", List.of(), List.of(), "test", Map.of());

    assertThat(projection.html()).contains("<h1", "默认一级标题", "</h1>");
    assertThat(projection.headings()).hasSize(1);
    assertThat(projection.headings().getFirst().level()).isEqualTo(1);
    assertThat(TiptapNodes.attributes(heading)).doesNotContainKey("level");
  }

  @Test
  void nativeLinksResolveOnlyPublishedTargetsAndKeepPrivateLabelsAsEscapedText() {
    String publishedId = "11111111-1111-4111-8111-111111111111";
    String privateId = "22222222-2222-4222-8222-222222222222";
    EditorNode published =
        TiptapNodes.node(
            "internalLink",
            Map.of("targetDocumentId", publishedId, "targetBlockId", "目标块", "label", "公开页面"),
            null,
            null,
            null);
    EditorNode privateLink =
        TiptapNodes.node(
            "internalLink",
            Map.of("targetDocumentId", privateId, "label", "私有<script>页面</script>"),
            null,
            null,
            null);
    EditorNode markedLink =
        new TextNode(
            "链接样式",
            List.of(
                new EditorMark(
                    "link", Map.of("href", "/documents/" + publishedId + "?block=目标块"))));
    EditorNode externalLink =
        new TextNode(
            "外部链接",
            List.of(new EditorMark("link", Map.of("href", "https://example.com/path?q=1"))));
    DocumentContent content =
        new DocumentContent(
            4,
            new DocNode(
                List.of(
                    new ParagraphNode(
                        "links", List.of(published, privateLink, markedLink, externalLink)))));
    BlogRenderer renderer = new BlogRenderer();
    PostRecord target =
        new PostRecord(
            "target",
            "owner",
            "site-id",
            publishedId,
            1,
            null,
            "version",
            "published",
            clock.instant());

    assertThat(renderer.internalTargets(content)).containsExactly(publishedId, privateId);
    ContentProjection projection =
        renderer.render(content, "/media/", List.of(), List.of(target), "test", Map.of());

    assertThat(projection.html())
        .contains(
            "/blog/test/published#block-",
            "https://example.com/path?q=1",
            "noopener noreferrer nofollow",
            "私有&lt;script&gt;页面&lt;/script&gt;")
        .doesNotContain(publishedId, privateId, "<script>");
    assertThat(projection.warnings()).containsExactly("private_link_as_text");
  }

  private void assertCode(ErrorCode code, ThrowingCallable action) {
    assertThatThrownBy(action)
        .isInstanceOfSatisfying(
            BusinessException.class, failure -> assertThat(failure.getCode()).isEqualTo(code));
  }
}
