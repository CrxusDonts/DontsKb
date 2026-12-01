package com.donts.backend.agent.infrastructure.execution.schedule;

import com.donts.backend.agent.application.schedule.ScheduleDispatch;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 服务端为持久计划轮询到点时刻，关闭客户端不影响运行。 */
@Component
@EnableScheduling
@ConditionalOnWebApplication
@ConditionalOnProperty(name = "backend.agent.worker-enabled", matchIfMissing = true)
@RequiredArgsConstructor
public class AgentSchedulePoller {
  /** 应用层原子投递用例。 */
  private final ScheduleDispatch dispatch;

  @Scheduled(fixedDelay = 1000)
  public void poll() {
    dispatch.poll();
  }
}
