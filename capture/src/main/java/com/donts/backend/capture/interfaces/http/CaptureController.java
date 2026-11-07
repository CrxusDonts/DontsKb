package com.donts.backend.capture.interfaces.http;

import com.donts.backend.capture.application.CaptureService;
import com.donts.backend.capture.application.dto.CaptureView;
import com.donts.backend.capture.domain.model.CaptureAction;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureKind;
import com.donts.backend.capture.domain.model.CaptureQuery;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.capture.domain.model.OrganizationState;
import com.donts.backend.capture.interfaces.http.dto.CreateRequest;
import com.donts.backend.capture.interfaces.http.dto.EditRequest;
import com.donts.backend.capture.interfaces.http.dto.LinksRequest;
import com.donts.backend.capture.interfaces.http.dto.RevisionRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.CurrentActor;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/captures")
@RequiredArgsConstructor
public class CaptureController {
  /**
   * 收集的正式业务用例，不访问模型或自动发布内容。
   */
  private final CaptureService captures;

  /**
   * 服务端认证提供的可信账号。
   */
  private final CurrentActor actor;

  @PostMapping
  public ApiResponse<CaptureView> create(
      @RequestBody CreateRequest request, HttpServletResponse response) {
    String ownerId = actor.requireUserId();
    if (request == null || "agent".equals(request.getSource())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CaptureInput input =
        new CaptureInput(
            request.getClientOperationId(),
            request.getRawText(),
            CaptureSource.fromCode(request.getSource()),
            request.getSourceUrl(),
            request.getUserTitle(),
            request.getNote(),
            request.getAssetIds());
    CaptureView created = captures.create(ownerId, input);
    response.setStatus(HttpServletResponse.SC_CREATED);
    response.setHeader(HttpHeaders.LOCATION, "/api/v1/captures/" + created.id());
    return ApiResponse.success(created);
  }

  @GetMapping
  public ApiResponse<PageResult<CaptureView>> list(
      @RequestParam(required = false) String organizationState,
      @RequestParam(defaultValue = "false") boolean trashed,
      @RequestParam(required = false) String kind,
      @RequestParam(required = false) String source,
      @RequestParam(defaultValue = "") String q,
      @RequestParam(defaultValue = "1") int page,
      @RequestParam(defaultValue = "20") int pageSize) {
    String ownerId = actor.requireUserId();
    CaptureQuery query =
        new CaptureQuery(
            organizationState == null ? null : OrganizationState.fromCode(organizationState),
            trashed,
            kind == null ? null : CaptureKind.fromCode(kind),
            source == null ? null : CaptureSource.fromCode(source),
            q,
            page,
            pageSize);
    return ApiResponse.success(captures.list(ownerId, query));
  }

  @GetMapping("/{id}")
  public ApiResponse<CaptureView> get(@PathVariable String id) {
    return ApiResponse.success(captures.get(actor.requireUserId(), id));
  }

  @PatchMapping("/{id}")
  public ApiResponse<CaptureView> edit(@PathVariable String id, @RequestBody EditRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        captures.edit(
            ownerId,
            id,
            request.getBaseRevision(),
            request.userTitleProvided(),
            request.getUserTitle(),
            request.noteProvided(),
            request.getNote()));
  }

  @PostMapping("/{id}/{action:trash|restore|archive|unarchive}")
  public ApiResponse<CaptureView> transition(
      @PathVariable String id, @PathVariable String action, @RequestBody RevisionRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        captures.transition(ownerId, id, request.baseRevision(), CaptureAction.fromCode(action)));
  }

  @PutMapping("/{id}/document-links")
  public ApiResponse<CaptureView> replaceLinks(
      @PathVariable String id, @RequestBody LinksRequest request) {
    String ownerId = actor.requireUserId();
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        captures.replaceLinks(ownerId, id, request.baseRevision(), request.documentIds()));
  }
}
