package com.donts.backend.publishing.interfaces.http;

import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.publishing.application.PublishingService;
import com.donts.backend.publishing.application.dto.SourceView;
import com.donts.backend.publishing.domain.model.PostRecord;
import com.donts.backend.publishing.domain.model.PublicationReceipt;
import com.donts.backend.publishing.domain.model.PublicationSnapshot;
import com.donts.backend.publishing.domain.model.SiteRecord;
import com.donts.backend.publishing.interfaces.http.dto.DraftInput;
import com.donts.backend.publishing.interfaces.http.dto.PrepareInput;
import com.donts.backend.publishing.interfaces.http.dto.PreviewView;
import com.donts.backend.publishing.interfaces.http.dto.PublishInput;
import com.donts.backend.publishing.interfaces.http.dto.RevisionInput;
import com.donts.backend.publishing.interfaces.http.dto.SiteInput;
import com.donts.backend.publishing.interfaces.http.dto.WithdrawInput;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/publishing")
@RequiredArgsConstructor
public class PublishingController {
  /**
   * 真实发布用例，不直接访问原文或对象存储。
   */
  private final PublishingService service;

  /**
   * 服务端可信账号，任何管理请求都不能自报owner。
   */
  private final CurrentActor actor;

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
  }

  @GetMapping("/site")
  public ApiResponse<SiteRecord> site() {
    return ApiResponse.success(service.site(actor.requireUserId()));
  }

  @PutMapping("/site")
  public ApiResponse<SiteRecord> saveSite(@RequestBody SiteInput input) {
    return ApiResponse.success(
        service.saveSite(actor.requireUserId(), input.baseRevision(), input.draft()));
  }

  @PostMapping("/site/withdrawals")
  public ApiResponse<PublicationReceipt> closeSite(@RequestBody WithdrawInput input) {
    return ApiResponse.success(
        service.withdrawSite(actor.requireUserId(), input.baseRevision(), input.operationId()));
  }

  @PostMapping("/site/previews")
  public ApiResponse<PreviewView> prepareSite(@RequestBody RevisionInput input) {
    String owner = actor.requireUserId();
    PublicationSnapshot preview = service.prepareSite(owner, input.baseRevision());
    return ApiResponse.success(view(owner, preview));
  }

  @GetMapping("/sources/{id}")
  public ApiResponse<SourceView> source(@PathVariable String id) {
    return ApiResponse.success(service.source(actor.requireUserId(), id));
  }

  @GetMapping("/posts")
  public ApiResponse<PageResult<PostRecord>> posts(
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "") String status,
      @RequestParam(defaultValue = "") String tag,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    return ApiResponse.success(
        service.posts(actor.requireUserId(), q.trim(), status, tag, page, pageSize));
  }

  @PostMapping("/posts/drafts")
  public ApiResponse<PostRecord> draft(@RequestBody DraftInput input) {
    return ApiResponse.success(
        service.saveDraft(
            actor.requireUserId(),
            input.sourceDocumentId(),
            input.baseRevision(),
            input.metadata()));
  }

  @PostMapping("/previews")
  public ApiResponse<PreviewView> prepare(@RequestBody PrepareInput input) {
    String owner = actor.requireUserId();
    return ApiResponse.success(
        view(
            owner,
            service.preparePost(
                owner, input.postId(), input.baseRevision(), input.sourceRevision())));
  }

  @GetMapping("/previews/{id}")
  public ApiResponse<PreviewView> preview(@PathVariable String id) {
    String owner = actor.requireUserId();
    return ApiResponse.success(view(owner, service.preview(owner, id)));
  }

  @PostMapping("/publications")
  public ApiResponse<PublicationReceipt> publish(@RequestBody PublishInput input) {
    return ApiResponse.success(
        service.publish(actor.requireUserId(), input.previewId(), input.operationId()));
  }

  @PostMapping("/posts/{id}/withdrawals")
  public ApiResponse<PublicationReceipt> withdraw(
      @PathVariable String id, @RequestBody WithdrawInput input) {
    return ApiResponse.success(
        service.withdraw(actor.requireUserId(), id, input.baseRevision(), input.operationId()));
  }

  @GetMapping("/previews/{id}/media/{key}")
  public void media(@PathVariable String id, @PathVariable String key, HttpServletResponse response)
      throws IOException {
    PublicBlogController.writeMedia(service.previewMedia(actor.requireUserId(), id, key), response);
  }

  private PreviewView view(String owner, PublicationSnapshot preview) {
    SiteRecord site = service.site(owner);
    String prefix =
        "/api/v1/public/blog/" + site.draft().siteKey() + "/media/" + preview.id() + "/";
    String html =
        preview
            .projection()
            .html()
            .replace(prefix, "/api/v1/publishing/previews/" + preview.id() + "/media/");
    return new PreviewView(preview, html);
  }
}
