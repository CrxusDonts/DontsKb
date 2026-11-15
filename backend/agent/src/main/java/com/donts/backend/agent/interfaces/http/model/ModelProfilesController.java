package com.donts.backend.agent.interfaces.http.model;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/** 本人模型目录，凭据只接收而不回显。 */
@RestController
@RequestMapping("/api/v1/agent/model-profiles")
@RequiredArgsConstructor
public class ModelProfilesController {
  /** 敏感配置响应的缓存头。 */
  private static final String CACHE_CONTROL = "Cache-Control";

  /** 禁止缓存响应。 */
  private static final String NO_STORE = "no-store";

  /** 模型目录用例。 */
  private final ModelProfiles profiles;

  /** 当前认证身份。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ModelCatalogView> list(
      @RequestParam(required = false) String cursor,
      @RequestParam(defaultValue = "20") int limit,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(profiles.listForSession(identity.capture(), cursor, limit));
  }

  @PostMapping
  public ApiResponse<ModelProfileView> create(
      @RequestBody ModelProfileCommand command, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(profiles.createForSession(identity.capture(), command));
  }

  @PutMapping("/{profileId}")
  public ApiResponse<ModelProfileView> update(
      @PathVariable String profileId,
      @RequestBody ModelProfileCommand command,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(profiles.updateForSession(identity.capture(), profileId, command));
  }

  @PutMapping("/default")
  public ApiResponse<ModelCatalogHead> selectDefault(
      @RequestBody ModelDefaultCommand command, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(profiles.selectDefaultForSession(identity.capture(), command));
  }

  @PostMapping("/{profileId}/archive")
  public ApiResponse<ModelProfileView> archive(
      @PathVariable String profileId,
      @RequestBody ModelArchiveCommand command,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(profiles.archiveForSession(identity.capture(), profileId, command));
  }
}
