package com.donts.backend.agent.interfaces.http.task;

import com.donts.backend.agent.application.task.ExecutionPolicies;
import com.donts.backend.agent.application.task.ExecutionSettingsValidationException;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsCommand;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/agent/execution-settings")
@RequiredArgsConstructor
public class ExecutionSettingsController {
  /** CACHE_CONTROL 的可信配置或持久化入口。 */
  private static final String CACHE_CONTROL = "Cache-Control";

  /** NO_STORE 的可信配置或持久化入口。 */
  private static final String NO_STORE = "no-store";

  /** policies 的可信配置或持久化入口。 */
  private final ExecutionPolicies policies;

  /** identity 的可信配置或持久化入口。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ExecutionSettingsView> get(HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(policies.get(identity.capture().ownerId()));
  }

  @PutMapping
  public ApiResponse<ExecutionSettingsView> save(
      @RequestBody ExecutionSettingsCommand command, HttpServletResponse response) {
    response.setHeader(CACHE_CONTROL, NO_STORE);
    return ApiResponse.success(policies.save(identity.capture().ownerId(), command));
  }

  @ExceptionHandler(ExecutionSettingsValidationException.class)
  public ApiResponse<Void> invalid(
      ExecutionSettingsValidationException error, HttpServletResponse response) {
    response.setStatus(400);
    response.setHeader(CACHE_CONTROL, NO_STORE);
    String description =
        error.fields().entrySet().stream()
            .map(entry -> entry.getKey() + ": " + entry.getValue())
            .collect(Collectors.joining("；"));
    return new ApiResponse<>(ErrorCode.INVALID_INPUT.getCode(), description, null);
  }
}
