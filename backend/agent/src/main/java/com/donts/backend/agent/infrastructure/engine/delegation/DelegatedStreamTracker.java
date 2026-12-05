package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.google.common.base.Utf8;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import org.apache.commons.lang3.StringUtils;

/**
 * 单个子任务事件流内的有界思考聚合与状态追踪器。
 */
final class DelegatedStreamTracker {
  /**
   * 单条思考步骤的 UTF-8 字节聚合上限（4KiB）。
   */
  private static final int MAX_THINKING_BYTES = 4096;

  /**
   * 已开始的模型迭代轮次计数。
   */
  private final AtomicInteger iteration = new AtomicInteger(0);

  /**
   * 模型最终答复正文。
   */
  private final AtomicReference<String> finalText = new AtomicReference<>();

  /**
   * 是否收到 SDK 超过最大迭代上限事件。
   */
  private final AtomicBoolean exceededMaxIters = new AtomicBoolean(false);

  /**
   * 是否已触发父任务工具预算耗尽。
   */
  private final AtomicBoolean budgetExhausted = new AtomicBoolean(false);

  /**
   * 当前未刷盘的思考块聚合缓冲（受 4KiB UTF-8 上限约束）。
   */
  private final StringBuilder thinkingBuffer = new StringBuilder();

  /**
   * 当前思考块累计 UTF-8 字节数。
   */
  private int thinkingBytes;

  /**
   * 当前思考块首个增量到达时的纳秒时刻。
   */
  private final AtomicLong thinkingStartedNanos = new AtomicLong(0L);

  int incrementIteration() {
    return iteration.incrementAndGet();
  }

  int currentIteration() {
    return iteration.get();
  }

  void recordFinalText(String text) {
    finalText.set(text);
  }

  String finalText() {
    return finalText.get();
  }

  void markExceededMaxIters() {
    exceededMaxIters.set(true);
  }

  boolean isExceededMaxIters() {
    return exceededMaxIters.get();
  }

  void markBudgetExhausted() {
    budgetExhausted.set(true);
  }

  boolean isBudgetExhausted() {
    return budgetExhausted.get();
  }

  /**
   * 以 UTF-8 码点安全边界追加思考增量文本，超过 4KiB 上限后停止累积。
   *
   * @param delta 本次模型输出的思考增量
   */
  synchronized void appendThinking(String delta) {
    if (StringUtils.isEmpty(delta) || thinkingBytes >= MAX_THINKING_BYTES) {
      return;
    }
    if (thinkingStartedNanos.get() == 0L) {
      thinkingStartedNanos.set(System.nanoTime());
    }
    int remaining = MAX_THINKING_BYTES - thinkingBytes;
    int deltaBytes = Utf8.encodedLength(delta);
    if (deltaBytes <= remaining) {
      thinkingBuffer.append(delta);
      thinkingBytes += deltaBytes;
      return;
    }
    String cut = BoundedToolOutput.readText(delta, 0, remaining).text();
    if (!cut.isEmpty()) {
      thinkingBuffer.append(cut);
      thinkingBytes += Utf8.encodedLength(cut);
    }
  }

  /**
   * 取出并清空当前缓冲的思考快照，缓冲为空时返回 {@code null}。
   *
   * @return 思考快照或空
   */
  synchronized ThinkingSnapshot drainThinking() {
    if (thinkingBuffer.isEmpty()) {
      return null;
    }
    String text = thinkingBuffer.toString();
    long started = thinkingStartedNanos.getAndSet(0L);
    long durationMs =
        started == 0L
            ? 0L
            : Math.max(0L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
    thinkingBuffer.setLength(0);
    thinkingBytes = 0;
    return new ThinkingSnapshot(text, durationMs);
  }

  /**
   * 单段思考块落库快照。
   *
   * @param text 已按 4KiB UTF-8 字节截断的思考文本
   * @param durationMs 该段思考耗时（毫秒）
   */
  record ThinkingSnapshot(String text, long durationMs) {}
}
