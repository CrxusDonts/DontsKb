package com.donts.backend.agent.interfaces.http.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.material.dto.DocumentCandidate;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateTaskRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.TaskActionRequest;
import com.donts.backend.common.dto.ApiResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class AgentController {
  /**
   * 可信身份下的会话、任务及材料用例入口。
   */
  private final AgentService agent;

  @GetMapping("/models")
  public ApiResponse<List<ModelView>> models() {
    return ApiResponse.success(agent.models());
  }

  @PostMapping("/conversations")
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<ConversationView> create(@RequestBody CreateConversationRequest request) {
    return ApiResponse.success(agent.create(request.operationId()));
  }

  @GetMapping("/conversations")
  public ApiResponse<List<ConversationView>> list() {
    return ApiResponse.success(agent.conversations());
  }

  @GetMapping("/conversations/{id}/snapshot")
  public ApiResponse<ConversationSnapshot> snapshot(@PathVariable String id) {
    return ApiResponse.success(agent.snapshot(id));
  }

  @PostMapping("/conversations/{id}/tasks")
  @ResponseStatus(HttpStatus.ACCEPTED)
  public ApiResponse<TaskView> submit(
      @PathVariable String id, @RequestBody CreateTaskRequest request) {
    return ApiResponse.success(
        agent.submit(
            id,
            request.operationId(),
            request.goal(),
            request.kind(),
            request.contextDocumentIds(),
            request.contextCaptureIds()));
  }

  @PostMapping("/tasks/{id}/cancel")
  public ApiResponse<TaskView> cancel(@PathVariable String id) {
    return ApiResponse.success(agent.cancel(id));
  }

  @GetMapping("/context-documents")
  public ApiResponse<List<DocumentCandidate>> context(@RequestParam String q) {
    return ApiResponse.success(agent.contextDocuments(q));
  }

  @GetMapping("/tasks/{id}/materials/{materialId}")
  public ApiResponse<MaterialPage> material(
      @PathVariable String id,
      @PathVariable String materialId,
      @RequestParam(defaultValue = "0") int offset) {
    return ApiResponse.success(agent.material(id, materialId, offset));
  }

  @PostMapping("/tasks/{id}/steer")
  public ApiResponse<TaskView> steer(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    return ApiResponse.success(
        agent.steer(id, request.operationId(), request.baseRevision(), request.instruction()));
  }

  @PostMapping("/tasks/{id}/resume")
  public ApiResponse<TaskView> resume(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    return ApiResponse.success(agent.resume(id, request.operationId(), request.baseRevision()));
  }

  @PatchMapping("/tasks/{id}")
  public ApiResponse<TaskView> edit(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    return ApiResponse.success(
        agent.edit(id, request.operationId(), request.baseRevision(), request.instruction()));
  }
}
