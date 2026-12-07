package com.donts.backend.blog.interfaces.http.share;

import com.donts.backend.blog.application.share.DocumentShareService;
import com.donts.backend.blog.application.share.dto.DocumentShareItem;
import com.donts.backend.blog.application.share.dto.DocumentShareView;
import com.donts.backend.blog.domain.share.DocumentShareRules;
import com.donts.backend.blog.interfaces.http.share.dto.RotateDocumentShareRequest;
import com.donts.backend.blog.interfaces.http.share.dto.UpsertDocumentShareRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 文章私密链接分享管理接口（需可信 opaque Bearer 会话）。 */
@RestController
@RequestMapping(DocumentShareRules.SHARE_API_PREFIX)
@RequiredArgsConstructor
public class DocumentShareController {
  private final DocumentShareService shares;
  private final CurrentActor actor;

  @GetMapping
  public ApiResponse<List<DocumentShareItem>> list(HttpServletResponse response) {
    noStore(response);
    List<DocumentShareItem> items = shares.list(actor.requireUserId());
    return ApiResponse.success(items);
  }

  @GetMapping("/documents/{documentId}")
  public ApiResponse<DocumentShareView> get(
      @PathVariable String documentId, HttpServletResponse response) {
    noStore(response);
    DocumentShareView view = shares.get(actor.requireUserId(), documentId).orElse(null);
    return ApiResponse.success(view);
  }

  @PutMapping("/documents/{documentId}")
  public ApiResponse<DocumentShareView> upsert(
      @PathVariable String documentId,
      @RequestBody UpsertDocumentShareRequest request,
      HttpServletResponse response) {
    noStore(response);
    if (request == null || request.getEnabled() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    DocumentShareView saved =
        shares.upsert(
            actor.requireUserId(),
            documentId,
            request.getEnabled(),
            request.getExpirationPolicy(),
            request.getExpiresAt(),
            request.getBaseRevision());
    return ApiResponse.success(saved);
  }

  @PostMapping("/documents/{documentId}/rotate")
  public ApiResponse<DocumentShareView> rotate(
      @PathVariable String documentId,
      @RequestBody RotateDocumentShareRequest request,
      HttpServletResponse response) {
    noStore(response);
    if (request == null || request.getBaseRevision() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    DocumentShareView rotated =
        shares.rotate(actor.requireUserId(), documentId, request.getBaseRevision());
    return ApiResponse.success(rotated);
  }

  @DeleteMapping("/documents/{documentId}")
  public ApiResponse<Void> delete(@PathVariable String documentId, HttpServletResponse response) {
    noStore(response);
    shares.delete(actor.requireUserId(), documentId);
    return ApiResponse.success(null);
  }

  private static void noStore(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    response.setHeader(SecurityHttpHeaders.X_CONTENT_TYPE_OPTIONS, SecurityHttpHeaders.NOSNIFF);
  }
}
