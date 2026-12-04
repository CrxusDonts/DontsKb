package com.donts.backend.blog.interfaces.http;

import com.donts.backend.blog.api.PublishingMetadataSuggestions;
import com.donts.backend.blog.application.*;
import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.dto.RenderedPreview;
import com.donts.backend.blog.application.dto.SourceView;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.PublicationReceipt;
import com.donts.backend.blog.domain.model.SiteRecord;
import com.donts.backend.blog.interfaces.http.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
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
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    SiteRecord site =
        siteService.saveSite(actor.requireUserId(), input.baseRevision(), input.draft());
    return ApiResponse.success(site);
  }

  @PostMapping("/site/withdrawals")
  public ApiResponse<PublicationReceipt> closeSite(@RequestBody WithdrawInput input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PublicationReceipt receipt =
        publicationService.withdrawSite(
            actor.requireUserId(), input.baseRevision(), input.operationId());
    return ApiResponse.success(receipt);
  }

  @PostMapping("/site/previews")
  public ApiResponse<PreviewView> prepareSite(@RequestBody RevisionInput input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String owner = actor.requireUserId();
    RenderedPreview rendered = previewService.prepareSiteView(owner, input.baseRevision());
    return ApiResponse.success(new PreviewView(rendered.preview(), rendered.html()));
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
    if (article == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(metadataSuggestions.suggest(actor.requireUserId(), article));
  }

  @PostMapping("/posts/drafts")
  public ApiResponse<PostRecord> draft(@RequestBody DraftInput input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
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
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String owner = actor.requireUserId();
    RenderedPreview rendered =
        previewService.preparePostView(
            owner, input.postId(), input.baseRevision(), input.sourceRevision());
    return ApiResponse.success(new PreviewView(rendered.preview(), rendered.html()));
  }

  @GetMapping("/previews/{id}")
  public ApiResponse<PreviewView> preview(@PathVariable String id) {
    String owner = actor.requireUserId();
    RenderedPreview rendered = previewService.previewView(owner, id);
    return ApiResponse.success(new PreviewView(rendered.preview(), rendered.html()));
  }

  @PostMapping("/publications")
  public ApiResponse<PublicationReceipt> publish(@RequestBody PublishInput input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PublicationReceipt receipt =
        publicationService.publish(actor.requireUserId(), input.previewId(), input.operationId());
    return ApiResponse.success(receipt);
  }

  @PostMapping("/posts/{id}/withdrawals")
  public ApiResponse<PublicationReceipt> withdraw(
      @PathVariable String id, @RequestBody WithdrawInput input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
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
}
