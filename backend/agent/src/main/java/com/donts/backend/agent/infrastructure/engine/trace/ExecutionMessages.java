package com.donts.backend.agent.infrastructure.engine.trace;

import com.donts.backend.agent.application.execution.TraceText;
import com.donts.backend.agent.application.execution.dto.*;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import io.agentscope.core.event.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;

/** 分别记录模型响应、工具结果和最终交付的回答。 */
public final class ExecutionMessages {
  /** 模型响应条目使用的显示名称。 */
  private static final String ASSISTANT_NAME = "assistant";

  /** 在租约下写入任务执行记录。 */
  private final ExecutionHistoryStore tasks;

  /** 当前租约，不序列化到公开历史。 */
  private final RunLease lease;

  /** 每个框架响应对应一个显示片段。 */
  private final Map<String, StringBuilder> replies = new LinkedHashMap<>();

  /** 模型响应开始时间。 */
  private final Instant started = Instant.now();

  /** 当前响应是否调用工具。 */
  private boolean acting;

  public ExecutionMessages(ExecutionHistoryStore tasks, RunLease lease) {
    this.tasks = tasks;
    this.lease = lease;
  }

  public void accept(AgentEvent event) {
    if (event instanceof ToolCallStartEvent) {
      acting = true;
    }
    if (event instanceof TextBlockDeltaEvent text) {
      StringBuilder reply =
          replies.computeIfAbsent(text.getReplyId(), ignored -> new StringBuilder());
      int remaining = 65536 - reply.length();
      if (remaining > 0) {
        reply.append(TraceText.limit(text.getDelta(), remaining));
      }
    }
  }

  /** 本阶段尚未经过交付检查的最终响应。普通工具调用前的说明仍立即记入执行记录。 */
  public static final class Pending {
    /** 单次推理阶段的候选；校验和落库跨 SDK 工作线程。 */
    private final AtomicReference<ExecutionMessages> candidate = new AtomicReference<>();

    public void settle(boolean accepted) {
      ExecutionMessages value = candidate.getAndSet(null);
      if (accepted && value != null) {
        value.persist();
      }
    }
  }

  public void complete(Pending pending) {
    if (!acting && pending != null) {
      pending.candidate.set(this);
    } else {
      persist();
    }
  }

  private void persist() {
    replies.forEach(
        (reply, text) -> {
          if (text.isEmpty()) {
            return;
          }
          String safe = TraceText.scrub(text.toString());
          ExecutionItem item =
              ExecutionItem.builder()
                  .id(UUID.randomUUID().toString())
                  .taskId(lease.taskId())
                  .callId(reply)
                  .kind(ExecutionItemKind.MESSAGE.getCode())
                  .name(ASSISTANT_NAME)
                  .status(
                      acting
                          ? ExecutionItemStatus.COMPLETED.getCode()
                          : ExecutionItemStatus.FINAL_CANDIDATE.getCode())
                  .preview(TraceText.limit(safe, 500))
                  .outputPreview("")
                  .startedAt(started)
                  .finishedAt(Instant.now())
                  .revision(1)
                  .build();
          ExecutionItemDetail detail =
              new ExecutionItemDetail(item, "", safe, false, text.length() >= 65536);
          tasks.toolExecution(lease, detail);
        });
  }
}
