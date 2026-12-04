package com.donts.backend.agent.interfaces.http.conversation;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.port.ConversationEventObserver;
import com.donts.backend.agent.application.conversation.port.ConversationEventObserver.Subscription;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter.SseEventBuilder;

/**
 * SSE 是公开 JSON envelope 之外的显式流式例外；仅观察，不拥有任务生命周期。
 */
@Slf4j
@RestController
@RequestMapping("/api/v1/agent/conversations")
@RequiredArgsConstructor
public class AgentEventsController {
  /**
   * SSE 保活心跳事件名。
   */
  private static final String SSE_HEARTBEAT = "heartbeat";

  /**
   * 捕获及重新验证当前设备会话的可信身份。
   */
  private final ExecutionIdentity identity;

  /**
   * 读取事件和快照以支持续传；观察连接不控制任务执行。
   */
  private final ConversationStore tasks;

  /**
   * 每会话共享的进程内唤醒通道。
   */
  private final ConversationEventObserver signal;

  /**
   * 本进程最多允许 64 个并发观察连接，断开后归还许可。
   */
  private final Semaphore observers = new Semaphore(64);

  @GetMapping(value = "/{id}/events", produces = "text/event-stream")
  public SseEmitter events(
      @PathVariable String id,
      @RequestParam(defaultValue = "0") long after,
      HttpServletResponse response) {
    SessionReference session = identity.capture();
    // 1. 先获取观察容量并注册唤醒订阅，再校验归属/游标并复用首次读取结果，避免建连重复查库或漏掉竞态唤醒。
    if (!observers.tryAcquire()) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }
    Subscription subscription = null;
    boolean handedOff = false;
    try {
      subscription = signal.register(id);
      List<AgentEventView> initialEvents = tasks.events(session.ownerId(), id, after);
      // 2. 校验通过后才设置流响应头并移交虚拟线程观察；任一步异常由 finally 清理订阅并归还许可。
      response.setHeader("Cache-Control", "no-cache, no-transform");
      response.setHeader("X-Accel-Buffering", "no");
      SseEmitter emitter = new SseEmitter(25000L);
      AtomicBoolean open = new AtomicBoolean(true);
      Subscription activeSubscription = subscription;
      Runnable close =
          () -> {
            open.set(false);
            activeSubscription.close();
          };
      emitter.onCompletion(close);
      emitter.onTimeout(close);
      emitter.onError(error -> close.run());
      Thread.ofVirtual()
          .name("dontskb-agent-observer")
          .start(
              () -> observe(emitter, open, session, id, after, initialEvents, activeSubscription));
      handedOff = true;
      return emitter;
    } finally {
      if (!handedOff) {
        if (subscription != null) {
          try {
            subscription.close();
          } catch (RuntimeException closeFailure) {
            log.warn(
                "Agent SSE 观察订阅回滚关闭失败：conversationId={}, cause={}",
                id,
                closeFailure.getClass().getSimpleName());
          }
        }
        observers.release();
      }
    }
  }

  private void observe(
      SseEmitter emitter,
      AtomicBoolean open,
      SessionReference session,
      String id,
      long after,
      List<AgentEventView> initialEvents,
      Subscription subscription) {
    // 1. 首轮直接消费建连校验阶段已读取的事件批次，随后每轮按序号续读并复验会话，连接窗口保持 24 秒。
    long cursor = after;
    long deadline = System.nanoTime() + 24_000_000_000L;
    boolean flushed = false;
    List<AgentEventView> pendingInitial = initialEvents;
    try (subscription) {
      while (open.get() && System.nanoTime() < deadline) {
        if (!identity.isActive(session)) {
          break;
        }
        List<AgentEventView> events;
        if (pendingInitial != null) {
          events = pendingInitial;
          pendingInitial = null;
        } else {
          events = tasks.events(session.ownerId(), id, cursor);
        }
        // 2. 发送成功后才推进本观察者游标；有效游标直接续读，无效游标要求重新同步快照。
        for (AgentEventView event : events) {
          SseEventBuilder message =
              SseEmitter.event().id(Long.toString(event.sequence())).name(event.kind());
          String payload = JsonUtils.toJson(event);
          message.data(payload);
          emitter.send(message);
          cursor = event.sequence();
          flushed = true;
        }
        if (events.size() < 200) {
          long remaining = deadline - System.nanoTime();
          if (remaining <= 0) {
            break;
          }
          // 首次建连且暂无积压事件时立即发出保活帧，确保响应头与首包穿透网关和浏览器缓冲。
          if (!flushed && open.get()) {
            sendHeartbeat(emitter, cursor);
            flushed = true;
          }
          Duration wait = Duration.ofNanos(Math.min(15_000_000_000L, remaining));
          boolean notified = subscription.await(wait);
          if (!notified && open.get() && System.nanoTime() < deadline) {
            sendHeartbeat(emitter, cursor);
          }
        }
      }
      emitter.complete();
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      emitter.complete();
    } catch (IOException error) {
      emitter.complete();
    } catch (Exception error) {
      log.warn(
          "Agent SSE 观察流异常终止，通知客户端重同步：conversationId={}, cursor={}, cause={}",
          id,
          cursor,
          error.getClass().getSimpleName());
      try {
        SseEventBuilder message = SseEmitter.event().name(ConversationEventKind.ERROR.getCode());
        String payload =
            JsonUtils.toJson(Map.of("code", ErrorCode.AGENT_RESYNC_REQUIRED.getCode()));
        message.data(payload);
        emitter.send(message);
      } catch (Exception sendFailure) {
        log.debug(
            "Agent SSE 异常帧发送跳过（观察端已断开）：conversationId={}, cause={}",
            id,
            sendFailure.getClass().getSimpleName());
      }
      emitter.complete();
    } finally {
      // 3. 正常、断线、会话撤销或发送失败均归还观察容量。
      observers.release();
    }
  }

  private static void sendHeartbeat(SseEmitter emitter, long cursor) throws IOException {
    SseEventBuilder heartbeat = SseEmitter.event().name(SSE_HEARTBEAT);
    String payload = JsonUtils.toJson(Map.of("sequence", cursor));
    heartbeat.data(payload);
    emitter.send(heartbeat);
  }
}
