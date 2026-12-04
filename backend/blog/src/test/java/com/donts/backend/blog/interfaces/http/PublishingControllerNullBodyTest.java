package com.donts.backend.blog.interfaces.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.blog.api.PublishingMetadataSuggestions;
import com.donts.backend.blog.application.DraftService;
import com.donts.backend.blog.application.PreviewService;
import com.donts.backend.blog.application.PublicationMedia;
import com.donts.backend.blog.application.PublicationService;
import com.donts.backend.blog.application.SiteService;
import com.donts.backend.blog.application.dto.RenderedPreview;
import com.donts.backend.blog.application.tag.PublishingTagService;
import com.donts.backend.blog.domain.model.ContentProjection;
import com.donts.backend.blog.domain.model.PostMetadata;
import com.donts.backend.blog.domain.model.PublicationKind;
import com.donts.backend.blog.domain.model.PublicationSnapshot;
import com.donts.backend.blog.interfaces.http.dto.PreviewView;
import com.donts.backend.blog.interfaces.http.tag.PublishingTagController;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class PublishingControllerNullBodyTest {
  @Test
  void rejectsNullRequestBodiesAcrossPublishingAndTagControllers() {
    SiteService siteService = mock(SiteService.class);
    DraftService draftService = mock(DraftService.class);
    PreviewService previewService = mock(PreviewService.class);
    PublicationService publicationService = mock(PublicationService.class);
    PublicationMedia media = mock(PublicationMedia.class);
    PublishingMetadataSuggestions suggestions = mock(PublishingMetadataSuggestions.class);
    CurrentActor actor = () -> "owner";
    PublishingController controller =
        new PublishingController(
            siteService,
            draftService,
            previewService,
            publicationService,
            media,
            suggestions,
            actor);

    assertInvalidInput(() -> controller.saveSite(null));
    assertInvalidInput(() -> controller.closeSite(null));
    assertInvalidInput(() -> controller.prepareSite(null));
    assertInvalidInput(() -> controller.suggestMetadata(null));
    assertInvalidInput(() -> controller.draft(null));
    assertInvalidInput(() -> controller.prepare(null));
    assertInvalidInput(() -> controller.publish(null));
    assertInvalidInput(() -> controller.withdraw("post-1", null));

    PublishingTagService tagService = mock(PublishingTagService.class);
    PublishingTagController tagController = new PublishingTagController(tagService, actor);
    assertInvalidInput(() -> tagController.change(null));

    verifyNoInteractions(
        siteService,
        draftService,
        previewService,
        publicationService,
        media,
        suggestions,
        tagService);
  }

  @Test
  void previewDelegatesHtmlMediaPrefixRenderingToPreviewServiceWithoutControllerSiteLookup() {
    SiteService siteService = mock(SiteService.class);
    DraftService draftService = mock(DraftService.class);
    PreviewService previewService = mock(PreviewService.class);
    PublicationService publicationService = mock(PublicationService.class);
    PublicationMedia media = mock(PublicationMedia.class);
    PublishingMetadataSuggestions suggestions = mock(PublishingMetadataSuggestions.class);
    PublishingController controller =
        new PublishingController(
            siteService,
            draftService,
            previewService,
            publicationService,
            media,
            suggestions,
            () -> "owner");

    PublicationSnapshot snapshot =
        PublicationSnapshot.builder()
            .id("preview-1")
            .ownerId("owner")
            .siteId("site-1")
            .postId("post-1")
            .kind(PublicationKind.POST.getCode())
            .baseRevision(1)
            .siteRevision(1)
            .metadata(new PostMetadata("标题", "slug", "", List.of(), false, null, List.of()))
            .projection(
                new ContentProjection(
                    "<p>/api/v1/public/blog/demo/media/preview-1/kept-in-text</p>",
                    "text",
                    List.of(),
                    List.of()))
            .resources(List.of())
            .version(1)
            .expiresAt(Instant.parse("2026-11-08T00:10:00Z"))
            .build();
    when(previewService.previewView("owner", "preview-1"))
        .thenReturn(
            new RenderedPreview(
                snapshot, "<img src=\"/api/v1/publishing/previews/preview-1/media/k1\"/>"));

    PreviewView view = controller.preview("preview-1").data();
    assertThat(view.html())
        .isEqualTo("<img src=\"/api/v1/publishing/previews/preview-1/media/k1\"/>");
    verifyNoInteractions(siteService);
  }

  private static void assertInvalidInput(Runnable call) {
    assertThatThrownBy(call::run)
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
  }
}
