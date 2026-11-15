package com.donts.backend.capture.interfaces.http.preview;

import com.donts.backend.capture.application.preview.CapturePreviewService;
import com.donts.backend.capture.domain.preview.model.CapturePreview;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/captures/{id}/url-preview")
@RequiredArgsConstructor
public class CapturePreviewController {
  /**
   * 真实元数据状态与显式重试，不接受任意URL绕过卡片归属。
   */
  private final CapturePreviewService previews;

  /**
   * 服务端可信账号。
   */
  private final CurrentActor actor;

  @ModelAttribute
  public void headers(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
  }

  @GetMapping
  public ApiResponse<CapturePreview> get(@PathVariable String id) {
    CapturePreview preview = previews.get(actor.requireUserId(), id);
    return ApiResponse.success(preview);
  }

  @PostMapping
  public ApiResponse<CapturePreview> retry(@PathVariable String id) {
    CapturePreview preview = previews.retry(actor.requireUserId(), id);
    return ApiResponse.success(preview);
  }
}
