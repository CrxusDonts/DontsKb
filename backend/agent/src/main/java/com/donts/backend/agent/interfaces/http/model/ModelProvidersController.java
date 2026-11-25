package com.donts.backend.agent.interfaces.http.model;

import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/agent/model-providers")
@RequiredArgsConstructor
public class ModelProvidersController {
  /** 缓存控制头。 */
  private static final String CACHE_CONTROL = "Cache-Control";

  /** 不缓存敏感配置。 */
  private static final String NO_STORE = "no-store";

  /** 服务商目录。 */
  private final ModelProviders providers;

  /** 会话身份。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ModelProviderList> list(HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(providers.list(identity.capture()));
  }

  @PostMapping
  public ApiResponse<ModelProviderView> create(
      @RequestBody ModelProviderCommand command, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(providers.create(identity.capture(), command));
  }

  @PutMapping("/{providerId}")
  public ApiResponse<ModelProviderView> update(
      @PathVariable String providerId,
      @RequestBody ModelProviderCommand command,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(providers.update(identity.capture(), providerId, command));
  }

  @PostMapping("/{providerId}/archive")
  public ApiResponse<ModelProviderView> archive(
      @PathVariable String providerId,
      @RequestBody ModelArchiveCommand command,
      HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(providers.archive(identity.capture(), providerId, command));
  }
}
