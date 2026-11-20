package com.donts.backend.capture.interfaces.http;

import com.donts.backend.capture.application.CaptureRelatedService;
import com.donts.backend.capture.application.dto.CaptureRelatedView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.CurrentActor;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/captures")
@RequiredArgsConstructor
public class CaptureRelatedController {
  private final CaptureRelatedService relatedService;
  private final CurrentActor actor;

  @GetMapping("/{id}/related-documents")
  public ApiResponse<CaptureRelatedView> relatedDocuments(
      @PathVariable String id, @RequestParam(defaultValue = "3") int limit) {
    CaptureRelatedView result = relatedService.related(actor.requireUserId(), id, limit);
    return ApiResponse.success(result);
  }
}
