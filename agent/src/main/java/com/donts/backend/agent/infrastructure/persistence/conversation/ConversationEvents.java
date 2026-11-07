package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.infrastructure.persistence.task.AgentMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.common.json.JsonUtils;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 在业务写入所在事务内追加会话事件，统一序号分配与事件载荷编码。
 * 调用者继续负责归属校验和会话锁；这里不另开事务，避免状态提交与事件脱节。
 */
@Component
@RequiredArgsConstructor
@Transactional(propagation = Propagation.MANDATORY)
public class ConversationEvents {
  /**
   * 参与调用方事务的会话序号与事件存储入口。
   */
  private final AgentMapper mapper;

  /**
   * 追加调用者已经准备好的载荷，保留消息增量和失败原因等事件语义。
   */
  public void append(TaskRow task, String kind, EventPayload payload) {
    // 序号推进与事件插入共同提交；插入失败时连同调用方业务修改一起回滚。
    long sequence = mapper.sequence(task.getConversationId());
    mapper.event(
        UUID.randomUUID().toString(),
        task.getConversationId(),
        task.getId(),
        sequence,
        kind,
        JsonUtils.toJson(payload));
  }

  /**
   * 在审批或外部操作改变任务后重新读取投影，再追加包含最新任务状态的事件。
   */
  public void appendTask(TaskRow task, String kind) {
    TaskRow saved = mapper.task(task.getOwnerId(), task.getId());
    append(task, kind, new EventPayload(saved.view(), null, null));
  }
}
