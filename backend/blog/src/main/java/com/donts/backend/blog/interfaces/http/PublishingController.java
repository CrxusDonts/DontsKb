package com.donts.backend.blog.interfaces.http;

import com.donts.backend.blog.api.PublishingMetadataSuggestions;
import com.donts.backend.blog.application.*;
import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.dto.SourceView;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.PublicationReceipt;
import com.donts.backend.blog.domain.model.PublicationSnapshot;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.blog.domain.model.SiteRecord;
import com.donts.backend.blog.interfaces.http.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/publishing")
@RequiredArgsConstructor
public class PublishingController {
  /** 真实发布用例，不直接访问原文或对象存储。 */
  private final SiteService siteService;

  private final DraftService draftService;
  private final PreviewService previewService;
  private final PublicationService publicationService;
  private final PublicationMedia media;
  private final PublishingMetadataSuggestions metadataSuggestions;

  /** 服务端可信账号，任何管理请求都不能自报owner。 */
  private final CurrentActor actor;

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
  }

  @GetMapping("/site")
  public ApiResponse<SiteRecord> site() {
    SiteRecord site = siteService.site(actor.requireUserId());
    return ApiResponse.success(site);
  }

  @PutMapping("/site")
  public ApiResponse<SiteRecord> saveSite(@RequestBody SiteInput input) {
    SiteRecord site =
        siteService.saveSite(actor.requireUserId(), input.baseRevision(), input.draft());
    return ApiResponse.success(site);
  }

  @PostMapping("/site/withdrawals")
  public ApiResponse<PublicationReceipt> closeSite(@RequestBody WithdrawInput input) {
    PublicationReceipt receipt =
        publicationService.withdrawSite(
            actor.requireUserId(), input.baseRevision(), input.operationId());
    return ApiResponse.success(receipt);
  }

  @PostMapping("/site/previews")
  public ApiResponse<PreviewView> prepareSite(@RequestBody RevisionInput input) {
    String owner = actor.requireUserId();
    PublicationSnapshot preview = previewService.prepareSite(owner, input.baseRevision());
    PreviewView previewView = view(owner, preview);
    return ApiResponse.success(previewView);
  }

  @GetMapping("/sources/{id}")
  public ApiResponse<SourceView> source(@PathVariable String id) {
    SourceView source = draftService.source(actor.requireUserId(), id);
    return ApiResponse.success(source);
  }

  @GetMapping("/posts")
  public ApiResponse<PageResult<PostRecord>> posts(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "") String status,
      @RequestParam(defaultValue = "") String tag,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    PageResult<PostRecord> posts =
        draftService.posts(actor.requireUserId(), q.trim(), status, tag, page, pageSize);
    return ApiResponse.success(posts);
  }

  @PostMapping("/metadata-suggestions")
  public ApiResponse<PublishingMetadataSuggestions.Suggestion> suggestMetadata(
      @RequestBody PublishingMetadataSuggestions.Article article) {
    return ApiResponse.success(metadataSuggestions.suggest(actor.requireUserId(), article));
  }

  @PostMapping("/posts/drafts")
  public ApiResponse<PostRecord> draft(@RequestBody DraftInput input) {
    PostRecord post =
        draftService.saveDraft(
            actor.requireUserId(),
            input.sourceDocumentId(),
            input.baseRevision(),
            input.metadata());
    return ApiResponse.success(post);
  }

  @PostMapping("/previews")
  public ApiResponse<PreviewView> prepare(@RequestBody PrepareInput input) {
    String owner = actor.requireUserId();
    PublicationSnapshot preview =
        previewService.preparePost(
            owner, input.postId(), input.baseRevision(), input.sourceRevision());
    PreviewView view = view(owner, preview);
    return ApiResponse.success(view);
  }

  @GetMapping("/previews/{id}")
  public ApiResponse<PreviewView> preview(@PathVariable String id) {
    String owner = actor.requireUserId();
    PublicationSnapshot preview = previewService.preview(owner, id);
    PreviewView view = view(owner, preview);
    return ApiResponse.success(view);
  }

  @PostMapping("/publications")
  public ApiResponse<PublicationReceipt> publish(@RequestBody PublishInput input) {
    PublicationReceipt receipt =
        publicationService.publish(actor.requireUserId(), input.previewId(), input.operationId());
    return ApiResponse.success(receipt);
  }

  @PostMapping("/posts/{id}/withdrawals")
  public ApiResponse<PublicationReceipt> withdraw(
      @PathVariable String id, @RequestBody WithdrawInput input) {
    PublicationReceipt receipt =
        publicationService.withdraw(
            actor.requireUserId(), id, input.baseRevision(), input.operationId());
    return ApiResponse.success(receipt);
  }

  @GetMapping("/previews/{id}/media/{key}")
  public void media(@PathVariable String id, @PathVariable String key, HttpServletResponse response)
      throws IOException {
    PublicMedia media = this.media.previewMedia(actor.requireUserId(), id, key);
    PublicBlogController.writeMedia(media, response);
  }

  private PreviewView view(String owner, PublicationSnapshot preview) {
    SiteRecord site = siteService.site(owner);
    String prefix =
        PublishingRules.PUBLIC_BLOG_API_PREFIX
            + site.draft().siteKey()
            + "/media/"
            + preview.id()
            + "/";
    String html =
        preview
            .projection()
            .html()
            .replace(prefix, "/api/v1/publishing/previews/" + preview.id() + "/media/");
    return new PreviewView(preview, html);
  }
}
