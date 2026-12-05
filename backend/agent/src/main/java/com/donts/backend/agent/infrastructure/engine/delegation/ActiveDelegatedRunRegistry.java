package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.task.port.DelegatedRunCancellation;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;

/**
 * 进程内活跃派生子任务的取消信号注册表，使单停请求立即中断目标子流而不影响兄弟子任务或父任务。
 */
@Component
public class ActiveDelegatedRunRegistry implements DelegatedRunCancellation {
  /**
   * 当前进程内正在执行的子任务取消句柄表，键为子任务 UUID。
   */
  private final ConcurrentHashMap<String, ActiveRunHandle> activeRuns = new ConcurrentHashMap<>();

  /**
   * 登记一个新的活跃子任务并返回其专属取消句柄。
   *
   * @param childId 派生子任务 UUID 标识
   * @return 绑定该次运行的取消句柄
   */
  public ActiveRunHandle register(String childId) {
    ActiveRunHandle handle = new ActiveRunHandle();
    activeRuns.put(childId, handle);
    return handle;
  }

  /**
   * 仅当注册表仍指向本次运行句柄时移除登记，防止误删同标识后续状态。
   *
   * @param childId 派生子任务 UUID 标识
   * @param handle 注册时返回的句柄实例
   */
  public void unregister(String childId, ActiveRunHandle handle) {
    if (childId != null && handle != null) {
      activeRuns.remove(childId, handle);
    }
  }

  @Override
  public void cancel(String childId) {
    if (StringUtils.isBlank(childId)) {
      return;
    }
    ActiveRunHandle handle = activeRuns.get(childId);
    if (handle != null) {
      handle.markCancelled();
    }
  }

  /**
   * 单个活跃子任务的进程内取消信号与状态持有者。
   */
  public static final class ActiveRunHandle {
    /**
     * 用于在 Reactor 订阅链上通过 takeUntilOther 立即中断子流的单次完成信号。
     */
    private final Sinks.Empty<Void> cancelSink = Sinks.empty();

    /**
     * 标记该子任务是否已收到用户手动单停指令。
     */
    private final AtomicBoolean cancelled = new AtomicBoolean(false);

    /**
     * 返回供子流监听的一次性取消信号。
     *
     * @return 取消完成信号 Mono
     */
    public Mono<Void> signal() {
      return cancelSink.asMono();
    }

    /**
     * 判断该子任务是否已被用户手动单停。
     *
     * @return 已触发手动单停时返回 true
     */
    public boolean isCancelled() {
      return cancelled.get();
    }

    void markCancelled() {
      cancelled.set(true);
      cancelSink.tryEmitEmpty();
    }
  }
}
