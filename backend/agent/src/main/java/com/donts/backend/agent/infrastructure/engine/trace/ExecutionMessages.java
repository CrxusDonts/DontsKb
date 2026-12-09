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

  /** 单次输出触及 MAX_TOKENS 时写入执行轨迹的稳定调用标识前缀。 */
  private static final String MAX_TOKENS_CALL_PREFIX = "max_tokens:g";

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

  /**
   * 构造绑定目标修订号的 {@code MAX_TOKENS} 截断轨迹调用标识前缀，用于断点续跑时按修订精准识别。
   *
   * @param goalRevision 当前任务目标修订号
   * @return 稳定调用标识前缀
   */
  public static String maxTokensCallPrefix(long goalRevision) {
    return MAX_TOKENS_CALL_PREFIX + goalRevision + ":";
  }

  /**
   * 将模型因触及 {@code MAX_TOKENS} 而中断的精简摘要记入执行轨迹，供时间线展示与后续断点续跑感知。
   *
   * @param tasks 执行轨迹存储端口
   * @param lease 当前运行租约
   * @param summary 截断摘要与改道说明
   */
  public static void recordTruncation(ExecutionHistoryStore tasks, RunLease lease, String summary) {
    if (tasks == null || lease == null || summary == null || summary.isBlank()) {
      return;
    }
    String safe = TraceText.scrub(summary);
    Instant now = Instant.now();
    ExecutionItem item =
        ExecutionItem.builder()
            .id(UUID.randomUUID().toString())
            .taskId(lease.taskId())
            .callId(maxTokensCallPrefix(lease.goalRevision()) + UUID.randomUUID())
            .kind(ExecutionItemKind.MESSAGE.getCode())
            .name(ASSISTANT_NAME)
            .status(ExecutionItemStatus.INTERRUPTED.getCode())
            .preview(TraceText.limit(safe, 500))
            .outputPreview("")
            .startedAt(now)
            .finishedAt(now)
            .revision(1)
            .build();
    ExecutionItemDetail detail = new ExecutionItemDetail(item, "", safe, false, false);
    tasks.toolExecution(lease, detail);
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
