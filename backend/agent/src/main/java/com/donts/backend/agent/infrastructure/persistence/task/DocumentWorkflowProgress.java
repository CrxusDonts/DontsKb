package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.HashMap;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** Persists stage progress under the same lease as the task. */
@Component
@RequiredArgsConstructor
public class DocumentWorkflowProgress {
  /** 读写同一任务的进度。 */
  private final AgentMapper mapper;

  /** 校验当前租约并保护更新。 */
  private final TaskFence fence;

  /** 提交进度更新时追加对话事件。 */
  private final ConversationEvents events;

  public DocumentWorkflowSource source(ExecutionLease lease) {
    return fence.fenced(lease, () -> row(lease).workflowSource());
  }

  public void step(ExecutionLease lease, String step) {
    update(lease, step, null, null);
  }

  public <T> T get(ExecutionLease lease, String key, Class<T> type) {
    return fence.fenced(
        lease,
        () -> {
          String value = checkpoint(row(lease)).data().get(key);
          return value == null ? null : JsonUtils.fromJson(value, type);
        });
  }

  public void save(ExecutionLease lease, String step, String key, Object value) {
    update(lease, step, key, JsonUtils.toJson(value));
  }

  private void update(ExecutionLease lease, String step, String key, String value) {
    fence.fenced(
        lease,
        () -> {
          TaskRow task = row(lease);
          DocumentWorkflowCheckpoint previous = checkpoint(task);
          if (key == null && step.equals(previous.step())) {
            return null;
          }
          Map<String, String> data = new HashMap<>(previous.data());
          if (key != null) {
            data.put(key, value);
          }
          String json = JsonUtils.toJson(new DocumentWorkflowCheckpoint(step, data));
          mapper.workflowCheckpoint(lease.ownerId(), lease.taskId(), json);
          task.setWorkflowCheckpoint(json);
          if (!step.equals(previous.step())) {
            events.append(
                task, ConversationEventKind.TASK, new EventPayload(task.view(), null, null));
          }
          return null;
        });
  }

  private TaskRow row(ExecutionLease lease) {
    TaskRow task = mapper.task(lease.ownerId(), lease.taskId());
    if (task == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return task;
  }

  private static DocumentWorkflowCheckpoint checkpoint(TaskRow row) {
    String saved = row.getWorkflowCheckpoint();
    return saved == null
        ? new DocumentWorkflowCheckpoint("read_source", Map.of())
        : JsonUtils.fromJson(saved, DocumentWorkflowCheckpoint.class);
  }
}
