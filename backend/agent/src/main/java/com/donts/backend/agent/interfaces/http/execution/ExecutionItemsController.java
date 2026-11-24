package com.donts.backend.agent.interfaces.http.execution;

import com.donts.backend.agent.application.execution.dto.*;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.identity.api.ExecutionIdentity;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/** 只读执行历史；重新打开记录不会重放工具。 */
@RestController
@RequestMapping("/api/v1/agent/tasks/{id}/execution-items")
@RequiredArgsConstructor
public class ExecutionItemsController {
  /** 按账号读取执行历史。 */
  private final ExecutionHistoryStore tasks;

  /** 当前设备的可信身份，不采信模型或客户端声明。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<ExecutionItemPage> list(
      @PathVariable String id, @RequestParam(required = false) String cursor) {
    return ApiResponse.success(tasks.executionItems(identity.capture().ownerId(), id, cursor));
  }

  @GetMapping("/{itemId}")
  public ApiResponse<ExecutionItemDetail> detail(
      @PathVariable String id, @PathVariable String itemId) {
    return ApiResponse.success(tasks.executionItem(identity.capture().ownerId(), id, itemId));
  }
}
