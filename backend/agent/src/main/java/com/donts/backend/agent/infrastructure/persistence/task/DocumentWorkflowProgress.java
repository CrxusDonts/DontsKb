package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.HashMap;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 在同一运行租约保护下持久化固定文档工作流的阶段进度与断点数据。
 */
@Component
@RequiredArgsConstructor
public class DocumentWorkflowProgress {
  /** 读写任务工作流进度的专属 Mapper。 */
  private final TaskMapper tasks;

  /** 校验当前租约并保护更新的围栏端口。 */
  private final TaskFence fence;

  /** 提交进度更新时追加对话事件。 */
  private final ConversationEvents events;

  public DocumentWorkflowSource source(RunLease lease) {
    return fence.fenced(lease, () -> row(lease).workflowSource());
  }

  public void step(RunLease lease, String step) {
    update(lease, step, null, null);
  }

  public <T> T get(RunLease lease, String key, Class<T> type) {
    return fence.fenced(
        lease,
        () -> {
          String value = checkpoint(row(lease)).data().get(key);
          return value == null ? null : JsonUtils.fromJson(value, type);
        });
  }

  public void save(RunLease lease, String step, String key, Object value) {
    update(lease, step, key, JsonUtils.toJson(value));
  }

  private void update(RunLease lease, String step, String key, String value) {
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
          tasks.workflowCheckpoint(lease.ownerId(), lease.taskId(), json);
          task.setWorkflowCheckpoint(json);
          if (!step.equals(previous.step())) {
            EventPayload payload = new EventPayload(task.view(), null, null);
            events.append(task, ConversationEventKind.TASK, payload);
          }
          return null;
        });
  }

  private TaskRow row(RunLease lease) {
    TaskRow task = tasks.task(lease.ownerId(), lease.taskId());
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
