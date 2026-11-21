package com.donts.backend.agent.interfaces.http.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.material.dto.DocumentCandidate;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateTaskRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.TaskActionRequest;
import com.donts.backend.common.dto.ApiResponse;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class AgentController {
  /**
   * 可信身份下的会话、任务及材料用例入口。
   */
  private final AgentService agent;

  @PostMapping("/conversations")
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<ConversationView> create(@RequestBody CreateConversationRequest request) {
    ConversationView conversation =
        agent.create(request.operationId(), request.initialModelSelection());
    return ApiResponse.success(conversation);
  }

  @GetMapping("/conversations")
  public ApiResponse<List<ConversationView>> list() {
    List<ConversationView> conversations = agent.conversations();
    return ApiResponse.success(conversations);
  }

  @GetMapping("/conversations/{id}/snapshot")
  public ApiResponse<ConversationSnapshot> snapshot(@PathVariable String id) {
    ConversationSnapshot snapshot = agent.snapshot(id);
    return ApiResponse.success(snapshot);
  }

  @PostMapping("/conversations/{id}/tasks")
  @ResponseStatus(HttpStatus.ACCEPTED)
  public ApiResponse<TaskView> submit(
      @PathVariable String id, @RequestBody CreateTaskRequest request) {
    TaskView task =
        agent.submit(
            id,
            request.operationId(),
            request.goal(),
            request.kind(),
            request.contextDocumentIds(),
            request.contextCaptureIds(),
            request.executionInputs(),
            request.expectedSelectionRevision(),
            request.workflow(),
            request.skillIds());
    return ApiResponse.success(task);
  }

  @PostMapping("/tasks/{id}/cancel")
  public ApiResponse<TaskView> cancel(@PathVariable String id) {
    TaskView task = agent.cancel(id);
    return ApiResponse.success(task);
  }

  @GetMapping("/context-documents")
  public ApiResponse<List<DocumentCandidate>> context(@RequestParam String q) {
    List<DocumentCandidate> documents = agent.contextDocuments(q);
    return ApiResponse.success(documents);
  }

  @GetMapping("/tasks/{id}/materials/{materialId}")
  public ApiResponse<MaterialPage> material(
      @PathVariable String id,
      @PathVariable String materialId,
      @RequestParam(defaultValue = "0") int offset) {
    MaterialPage material = agent.material(id, materialId, offset);
    return ApiResponse.success(material);
  }

  @GetMapping("/tasks/{id}/messages")
  public ApiResponse<com.donts.backend.agent.application.task.dto.StreamMessagePage> messages(
      @PathVariable String id, @RequestParam String cursor) {
    return ApiResponse.success(agent.messages(id, cursor));
  }

  @PostMapping("/tasks/{id}/steer")
  public ApiResponse<TaskView> steer(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    TaskView task =
        agent.steer(id, request.operationId(), request.baseRevision(), request.instruction());
    return ApiResponse.success(task);
  }

  @PostMapping("/tasks/{id}/resume")
  public ApiResponse<TaskView> resume(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    TaskView task = agent.resume(id, request.operationId(), request.baseRevision());
    return ApiResponse.success(task);
  }

  @PatchMapping("/tasks/{id}")
  public ApiResponse<TaskView> edit(
      @PathVariable String id, @RequestBody TaskActionRequest request) {
    TaskView task =
        agent.edit(id, request.operationId(), request.baseRevision(), request.instruction());
    return ApiResponse.success(task);
  }
}
