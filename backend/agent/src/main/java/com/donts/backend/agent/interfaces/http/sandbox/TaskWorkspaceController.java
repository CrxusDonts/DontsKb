package com.donts.backend.agent.interfaces.http.sandbox;

import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.TaskWorkspaceView;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 任务工作区只读聚合（输入/自动产物/文件树/终端命令）入口。
 */
@RestController
@RequestMapping("/api/v1/agent/tasks/{id}")
@RequiredArgsConstructor
public class TaskWorkspaceController {
  /** 工作区产物与聚合用例。 */
  private final WorkspaceOutputs workspace;

  /** 可信当前设备身份。 */
  private final ExecutionIdentity identity;

  @GetMapping("/workspace")
  public ApiResponse<TaskWorkspaceView> workspace(
      @PathVariable String id, HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
    TaskWorkspaceView view = workspace.readWorkspace(identity.capture().ownerId(), id);
    return ApiResponse.success(view);
  }
}
