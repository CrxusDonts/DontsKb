package com.donts.backend.blog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.blog.application.BlogPublicOrigin;
import com.donts.backend.blog.application.PublicationMedia;
import com.donts.backend.blog.application.PublishingAccess;
import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.render.BlogRenderer;
import com.donts.backend.blog.application.share.DocumentShareService;
import com.donts.backend.blog.application.share.dto.DocumentShareItem;
import com.donts.backend.blog.application.share.dto.DocumentShareView;
import com.donts.backend.blog.application.share.dto.RenderedSharedDocument;
import com.donts.backend.blog.application.share.dto.ShareExpirationPolicy;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.share.DocumentShare;
import com.donts.backend.blog.domain.share.DocumentShareRepository;
import com.donts.backend.blog.domain.share.DocumentShareRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

class DocumentShareServiceTest {
  private static final String OWNER = "owner-1";
  private static final String DOC_ID = "11111111-1111-4111-8111-111111111111";
  private static final String DOC_ID_2 = "22222222-2222-4222-8222-222222222222";
  private static final String IMAGE_ID = "33333333-3333-4333-8333-333333333333";
  private static final String FILE_ID = "44444444-4444-4444-8444-444444444444";
  private static final Instant NOW = Instant.parse("2026-12-07T08:00:00Z");

  private final InMemoryShareRepository repository = new InMemoryShareRepository();
  private final KnowledgeApi knowledge = mock(KnowledgeApi.class);
  private final AssetApi assets = mock(AssetApi.class);

  @SuppressWarnings("unchecked")
  private final ObjectProvider<AssetApi> assetProvider = mock(ObjectProvider.class);

  private final PublishingRepository publishingRepo = mock(PublishingRepository.class);
  private final MutableClock clock = new MutableClock(NOW);
  private DocumentShareService service;

  @BeforeEach
  void setUp() {
    when(assetProvider.getIfAvailable()).thenReturn(assets);
    PublishingAccess access = new PublishingAccess(publishingRepo, clock);
    PublicationMedia media = new PublicationMedia(publishingRepo, assetProvider, access);
    service =
        new DocumentShareService(
            repository,
            knowledge,
            media,
            new BlogRenderer(),
            clock,
            new BlogPublicOrigin("https://kb.ddonts.com"));
  }

  @Test
  void createUpdateExpireRotateAndDeleteLifecycle() {
    when(knowledge.readSnapshot(OWNER, DOC_ID)).thenReturn(snapshot(DOC_ID, "标题 A", 1L));
    when(knowledge.listOwnedDocuments(OWNER, List.of(DOC_ID)))
        .thenReturn(List.of(new DocumentReference(DOC_ID, "标题 A", 1L, false)));

    DocumentShareView created =
        service.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.NEVER, null, 0L);
    assertThat(created.documentId()).isEqualTo(DOC_ID);
    assertThat(created.enabled()).isTrue();
    assertThat(created.expired()).isFalse();
    assertThat(created.expiresAt()).isNull();
    assertThat(created.revision()).isEqualTo(1L);
    assertThat(created.token()).matches("^[A-Za-z0-9_-]{43}$");
    assertThat(created.url()).isEqualTo("https://kb.ddonts.com/s/" + created.token());

    Instant future = NOW.plusSeconds(3600);
    DocumentShareView withExpiry =
        service.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.UNTIL, future, 1L);
    assertThat(withExpiry.expiresAt()).isEqualTo(future);
    assertThat(withExpiry.revision()).isEqualTo(2L);

    // 推进时间超过有效期：此时已过期，关闭时 KEEP 保留原 expiresAt 且不报错
    clock.set(future.plusSeconds(60));
    DocumentShareView disabledExpired =
        service.upsert(OWNER, DOC_ID, false, ShareExpirationPolicy.KEEP, null, 2L);
    assertThat(disabledExpired.enabled()).isFalse();
    assertThat(disabledExpired.expired()).isTrue();
    assertThat(disabledExpired.expiresAt()).isEqualTo(future);
    assertThat(disabledExpired.revision()).isEqualTo(3L);

    // 直接沿用已过期的 expiresAt 重新开启必须拒绝
    assertThatThrownBy(
            () -> service.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.KEEP, null, 3L))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);

    // 显式切为永久有效后重新开启成功
    DocumentShareView reopened =
        service.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.NEVER, null, 3L);
    assertThat(reopened.enabled()).isTrue();
    assertThat(reopened.expired()).isFalse();
    assertThat(reopened.expiresAt()).isNull();
    assertThat(reopened.revision()).isEqualTo(4L);

    // CAS 冲突必须拒绝
    assertThatThrownBy(
            () -> service.upsert(OWNER, DOC_ID, false, ShareExpirationPolicy.KEEP, null, 3L))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.REVISION_CONFLICT);

    // 轮换 token 后旧 token 立即失效
    String oldToken = reopened.token();
    DocumentShareView rotated = service.rotate(OWNER, DOC_ID, 4L);
    assertThat(rotated.token()).isNotEqualTo(oldToken);
    assertThat(rotated.revision()).isEqualTo(5L);
    assertThatThrownBy(() -> service.readPage(oldToken))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);

    // 删除后列表为空，重复删除 404
    service.delete(OWNER, DOC_ID);
    assertThat(service.get(OWNER, DOC_ID)).isEmpty();
    assertThatThrownBy(() -> service.delete(OWNER, DOC_ID))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);
  }

  @Test
  void readPageLiveSyncsRevisionCachesWithinRevisionAndIsolatesMedia() {
    DocumentContent contentV1 = contentWithImageAndAttachment("第一版正文");
    DocumentContent contentV2 = contentWithImageAndAttachment("第二版更新正文");
    DocumentSnapshot v1 = snapshot(DOC_ID, "实时文章", 1L, contentV1, NOW);
    DocumentSnapshot v2 = snapshot(DOC_ID, "实时文章已改名", 2L, contentV2, NOW.plusSeconds(120));
    when(knowledge.readSnapshot(OWNER, DOC_ID)).thenReturn(v1);
    AssetView imageView = new AssetView(IMAGE_ID, "diagram.png", "image/png", 4L, "sha-img", NOW);
    AssetView pdfView =
        new AssetView(FILE_ID, "secret.pdf", "application/pdf", 12L, "sha-pdf", NOW);
    when(assets.listOwned(eq(OWNER), any())).thenReturn(List.of(imageView, pdfView));
    when(assets.read(OWNER, IMAGE_ID))
        .thenReturn(new AssetDownload(imageView, new byte[] {1, 2, 3, 4}));

    DocumentShareView created =
        service.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.NEVER, null, 0L);

    RenderedSharedDocument first = service.readPage(created.token());
    RenderedSharedDocument second = service.readPage(created.token());
    assertThat(first.title()).isEqualTo("实时文章");
    assertThat(first.html()).contains("第一版正文");
    assertThat(first.html()).contains("/s/" + created.token() + "/media/");
    assertThat(first.html()).doesNotContain(IMAGE_ID);
    assertThat(first.html()).doesNotContain(FILE_ID);
    assertThat(second).isEqualTo(first);
    // 同一文档版本命中内存缓存，资产清单仅查询一次
    verify(assets, times(1)).listOwned(eq(OWNER), any());

    // 安全图片可通过派生 mediaKey 访问，普通附件绝不放行
    String expectedKey = DocumentShareRules.mediaKey(created.id(), created.token(), IMAGE_ID);
    PublicMedia media = service.readMedia(created.token(), expectedKey);
    assertThat(media.bytes()).containsExactly(1, 2, 3, 4);
    assertThat(media.binding().mimeType()).isEqualTo("image/png");

    String nonImageKey = DocumentShareRules.mediaKey(created.id(), created.token(), FILE_ID);
    assertThatThrownBy(() -> service.readMedia(created.token(), nonImageKey))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);

    // 文档升级到 revision=2 后实时反映最新正文
    when(knowledge.readSnapshot(OWNER, DOC_ID)).thenReturn(v2);
    RenderedSharedDocument updated = service.readPage(created.token());
    assertThat(updated.title()).isEqualTo("实时文章已改名");
    assertThat(updated.html()).contains("第二版更新正文");
  }

  @Test
  void trashedDocumentBlocksAnonymousAccessAndShowsInactiveInList() {
    when(knowledge.readSnapshot(OWNER, DOC_ID)).thenReturn(snapshot(DOC_ID, "活动文档", 1L));
    when(knowledge.readSnapshot(OWNER, DOC_ID_2)).thenReturn(snapshot(DOC_ID_2, "将进回收站", 1L));
    DocumentShareView activeShare =
        service.upsert(OWNER, DOC_ID, true, ShareExpirationPolicy.NEVER, null, 0L);
    DocumentShareView trashedShare =
        service.upsert(OWNER, DOC_ID_2, true, ShareExpirationPolicy.NEVER, null, 0L);

    // 模拟 DOC_ID_2 移入回收站（readSnapshot 和 requireActiveDocuments 均抛 NOT_FOUND，listOwnedDocuments 返回
    // trashed=true）
    when(knowledge.readSnapshot(OWNER, DOC_ID_2))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    doThrow(new BusinessException(ErrorCode.NOT_FOUND))
        .when(knowledge)
        .requireActiveDocuments(OWNER, List.of(DOC_ID_2));
    when(knowledge.listOwnedDocuments(eq(OWNER), eq(List.of(DOC_ID_2))))
        .thenReturn(List.of(new DocumentReference(DOC_ID_2, "将进回收站", 1L, true)));
    when(knowledge.listOwnedDocuments(eq(OWNER), eq(List.of(DOC_ID, DOC_ID_2))))
        .thenReturn(
            List.of(
                new DocumentReference(DOC_ID, "活动文档", 1L, false),
                new DocumentReference(DOC_ID_2, "将进回收站", 1L, true)));
    when(knowledge.listOwnedDocuments(eq(OWNER), eq(List.of(DOC_ID_2, DOC_ID))))
        .thenReturn(
            List.of(
                new DocumentReference(DOC_ID, "活动文档", 1L, false),
                new DocumentReference(DOC_ID_2, "将进回收站", 1L, true)));

    assertThatThrownBy(() -> service.readPage(trashedShare.token()))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);

    // 允许关闭已进回收站文档的分享
    DocumentShareView disabled =
        service.upsert(OWNER, DOC_ID_2, false, ShareExpirationPolicy.KEEP, null, 1L);
    assertThat(disabled.enabled()).isFalse();

    // 不允许重新开启回收站文档的分享
    assertThatThrownBy(
            () -> service.upsert(OWNER, DOC_ID_2, true, ShareExpirationPolicy.KEEP, null, 2L))
        .isInstanceOf(BusinessException.class)
        .extracting(e -> ((BusinessException) e).getCode())
        .isEqualTo(ErrorCode.NOT_FOUND);

    List<DocumentShareItem> items = service.list(OWNER);
    assertThat(items).hasSize(2);
    assertThat(items)
        .filteredOn(item -> item.documentId().equals(activeShare.documentId()))
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.documentActive()).isTrue();
              assertThat(item.documentTitle()).isEqualTo("活动文档");
            });
    assertThat(items)
        .filteredOn(item -> item.documentId().equals(trashedShare.documentId()))
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.documentActive()).isFalse();
              assertThat(item.documentTitle()).isEqualTo("将进回收站");
            });
  }

  private static DocumentSnapshot snapshot(String id, String title, long revision) {
    DocumentContent content =
        new DocumentContent(
            4, new DocNode(List.of(new ParagraphNode("p1", List.of(new TextNode("默认内容", null))))));
    return snapshot(id, title, revision, content, NOW);
  }

  private static DocumentSnapshot snapshot(
      String id, String title, long revision, DocumentContent content, Instant updatedAt) {
    return new DocumentSnapshot(id, title, content, revision, updatedAt, List.of());
  }

  private static DocumentContent contentWithImageAndAttachment(String bodyText) {
    EditorNode image =
        TiptapNodes.node(
            "assetImage",
            Map.of(
                "blockId",
                "img1",
                "assetId",
                IMAGE_ID,
                "filename",
                "diagram.png",
                "mimeType",
                "image/png",
                "size",
                4L,
                "alt",
                "架构图"),
            null,
            null,
            null);
    EditorNode attachment =
        TiptapNodes.node(
            "attachment",
            Map.of(
                "blockId",
                "att1",
                "assetId",
                FILE_ID,
                "filename",
                "secret.pdf",
                "mimeType",
                "application/pdf",
                "size",
                12L),
            null,
            null,
            null);
    List<EditorNode> blocks =
        List.of(new ParagraphNode("p1", List.of(new TextNode(bodyText, null))), image, attachment);
    return new DocumentContent(4, new DocNode(blocks));
  }

  private static final class MutableClock extends Clock {
    private Instant instant;

    private MutableClock(Instant instant) {
      this.instant = instant;
    }

    private void set(Instant instant) {
      this.instant = instant;
    }

    @Override
    public ZoneOffset getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return instant;
    }
  }

  private static final class InMemoryShareRepository implements DocumentShareRepository {
    private final Map<String, DocumentShare> byKey = new LinkedHashMap<>();

    @Override
    public void lockOwner(String ownerId) {}

    @Override
    public Optional<DocumentShare> findByOwnerAndDocument(String ownerId, String documentId) {
      return Optional.ofNullable(byKey.get(ownerId + ":" + documentId));
    }

    @Override
    public Optional<DocumentShare> findByToken(String token) {
      return byKey.values().stream().filter(s -> s.token().equals(token)).findFirst();
    }

    @Override
    public List<DocumentShare> listByOwner(String ownerId) {
      List<DocumentShare> result = new ArrayList<>();
      for (DocumentShare share : byKey.values()) {
        if (share.ownerId().equals(ownerId)) {
          result.add(share);
        }
      }
      result.sort((a, b) -> b.updatedAt().compareTo(a.updatedAt()));
      return result;
    }

    @Override
    public void insert(DocumentShare share) {
      byKey.put(share.ownerId() + ":" + share.documentId(), share);
    }

    @Override
    public boolean update(DocumentShare share, long expectedRevision) {
      String key = share.ownerId() + ":" + share.documentId();
      DocumentShare existing = byKey.get(key);
      if (existing == null || existing.revision() != expectedRevision) {
        return false;
      }
      byKey.put(key, share);
      return true;
    }

    @Override
    public boolean deleteByOwnerAndDocument(String ownerId, String documentId) {
      return byKey.remove(ownerId + ":" + documentId) != null;
    }
  }
}
