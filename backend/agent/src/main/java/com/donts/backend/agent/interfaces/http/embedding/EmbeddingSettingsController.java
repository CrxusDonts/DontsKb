package com.donts.backend.agent.interfaces.http.embedding;

import com.donts.backend.agent.application.embedding.EmbeddingSettingsService;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsCommand;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsView;
import com.donts.backend.agent.application.embedding.dto.EmbeddingTestResult;
import com.donts.backend.agent.interfaces.http.embedding.dto.SaveEmbeddingSettingsRequest;
import com.donts.backend.agent.interfaces.http.embedding.dto.TestEmbeddingSettingsRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 账号级语义检索 Embedding 配置与连通测试 HTTP 入口。 */
@RestController
@RequestMapping("/api/v1/agent/embedding-settings")
@RequiredArgsConstructor
public class EmbeddingSettingsController {
  /** 禁止缓存响应头键。 */
  private static final String CACHE_CONTROL = "Cache-Control";

  /** 禁止缓存响应头值。 */
  private static final String NO_STORE = "no-store";

  /** 语义检索配置用例服务。 */
  private final EmbeddingSettingsService settings;

  /** 当前可信会话身份。 */
  private final ExecutionIdentity identity;

  /** 读取当前账号语义检索配置、引用服务商状态与索引进度。 */
  @GetMapping
  public ApiResponse<EmbeddingSettingsView> read(HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(settings.read(identity.capture()));
  }

  /** 幂等保存当前账号语义检索配置。 */
  @PutMapping
  public ApiResponse<EmbeddingSettingsView> save(
      @RequestBody SaveEmbeddingSettingsRequest request, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    if (request == null
        || request.operationId() == null
        || request.baseRevision() == null
        || request.enabled() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    EmbeddingSettingsCommand command =
        EmbeddingSettingsCommand.builder()
            .operationId(request.operationId())
            .baseRevision(request.baseRevision())
            .enabled(request.enabled())
            .providerId(request.providerId())
            .modelName(request.modelName())
            .dimensions(request.dimensions())
            .build();
    return ApiResponse.success(settings.save(identity.capture(), command));
  }

  /** 使用选定模型服务商与向量模型执行一次连通性测试。 */
  @PostMapping("/test")
  public ApiResponse<EmbeddingTestResult> test(
      @RequestBody TestEmbeddingSettingsRequest request, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(
        settings.test(
            identity.capture(), request.providerId(), request.modelName(), request.dimensions()));
  }
}
