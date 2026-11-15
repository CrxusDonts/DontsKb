package com.donts.backend.agent.interfaces.http.model;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelectionCommand;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/** 当前账号会话的显式模型选择。 */
@RestController
@RequestMapping("/api/v1/agent/conversations/{conversation}/model")
@RequiredArgsConstructor
public class ConversationModelController {
  /** 会话选择用例。 */
  private final TaskModelSelections selections;

  /** 当前认证身份。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ConversationModelSelection> get(
      @PathVariable String conversation, HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return ApiResponse.success(selections.getForSession(identity.capture(), conversation));
  }

  @PutMapping
  public ApiResponse<ConversationModelSelection> change(
      @PathVariable String conversation,
      @RequestBody ModelSelectionCommand command,
      HttpServletResponse response) {
    response.setHeader("Cache-Control", "no-store");
    return ApiResponse.success(
        selections.changeForSession(identity.capture(), conversation, command));
  }
}
