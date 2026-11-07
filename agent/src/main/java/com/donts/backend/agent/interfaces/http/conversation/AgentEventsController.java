package com.donts.backend.agent.interfaces.http.conversation;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * SSE 是公开 JSON envelope 之外的显式流式例外；仅观察，不拥有任务生命周期。
 */
@RestController
@RequestMapping("/api/v1/agent/conversations")
@RequiredArgsConstructor
public class AgentEventsController {
  /**
   * 捕获及重新验证当前设备会话的可信身份。
   */
  private final ExecutionIdentity identity;

  /**
   * 读取权威事件与快照续传边界，观察连接不拥有执行生命周期。
   */
  private final TaskStore tasks;

  /**
   * 本进程最多允许 64 个并发观察连接，断开后归还许可。
   */
  private final Semaphore observers = new Semaphore(64);

  @GetMapping(value = "/{id}/events", produces = "text/event-stream")
  public SseEmitter events(@PathVariable String id, @RequestParam(defaultValue = "0") long after) {
    SessionReference session = identity.capture();
    // 1. 在提交流响应前检查归属及过期/未来游标，错误继续使用 ApiResponse。
    tasks.events(session.ownerId(), id, after);
    // 2. 获得观察容量后才创建有界连接；关闭连接仅结束观察，不取消任务。
    if (!observers.tryAcquire()) {
      throw new BusinessException(ErrorCode.RATE_LIMITED);
    }
    SseEmitter emitter = new SseEmitter(25000L);
    AtomicBoolean open = new AtomicBoolean(true);
    emitter.onCompletion(() -> open.set(false));
    emitter.onTimeout(() -> open.set(false));
    emitter.onError(error -> open.set(false));
    Thread.ofVirtual()
        .name("dontskb-agent-observer")
        .start(() -> observe(emitter, open, session, id, after));
    return emitter;
  }

  private void observe(
      SseEmitter emitter, AtomicBoolean open, SessionReference session, String id, long after) {
    // 1. 每轮以权威序号续读并重新验证会话，轮询窗口以 24 秒为目标，不延长任务租约。
    long cursor = after;
    long deadline = System.nanoTime() + 24_000_000_000L;
    try {
      while (open.get() && System.nanoTime() < deadline) {
        if (!identity.isActive(session)) {
          break;
        }
        List<AgentEventView> events = tasks.events(session.ownerId(), id, cursor);
        // 2. 发送成功后才推进本观察者游标；有效游标直接续读，无效游标要求重新同步快照。
        for (AgentEventView event : events) {
          emitter.send(
              SseEmitter.event()
                  .id(Long.toString(event.sequence()))
                  .name(event.kind())
                  .data(JsonUtils.toJson(event)));
          cursor = event.sequence();
        }
        if (events.size() < 200) {
          emitter.send(
              SseEmitter.event()
                  .name("heartbeat")
                  .data(JsonUtils.toJson(Map.of("sequence", cursor))));
          Thread.sleep(1000);
        }
      }
      emitter.complete();
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      emitter.complete();
    } catch (IOException error) {
      emitter.complete();
    } catch (Exception error) {
      try {
        emitter.send(
            SseEmitter.event()
                .name("error")
                .data(JsonUtils.toJson(Map.of("code", "agent_resync_required"))));
      } catch (Exception ignored) {
        /* 观察已断开，任务继续由 worker 执行。 */
      }
      emitter.complete();
    } finally {
      // 3. 正常、断线、会话撤销或发送失败均归还观察容量。
      observers.release();
    }
  }
}
