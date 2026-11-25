package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.Instant;
import java.util.function.BooleanSupplier;
import lombok.Builder;

/**
 * 单次工具调用的可信运行上下文，由 ToolDispatcher 注入工具处理器，隔离跨请求共享状态。
 *
 * @param lease 本次运行的可信租约围栏
 * @param callId 模型或框架为本次调用分配的稳定调用标识
 * @param toolName 精确注册工具名
 * @param inputHash 规范化输入参数的 SHA-256 摘要，用于幂等、审批绑定与防空转识别
 * @param deadline 本次调用必须服从的截止时刻，可为空
 * @param active 返回本次运行是否仍处于未取消、未失租的活跃状态
 * @param sandboxFiles 当前任务授权的沙箱文件入口，沙箱能力缺省时为空
 */
@Builder(toBuilder = true)
public record ToolCall(
    RunLease lease,
    String callId,
    String toolName,
    String inputHash,
    Instant deadline,
    BooleanSupplier active,
    SandboxFiles sandboxFiles) {
  /**
   * 便捷判断当前工具调用是否仍允许继续执行。
   *
   * @return 未传入取消信号或信号返回 true 时返回 true
   */
  @JsonIgnore
  public boolean isActive() {
    return active == null || active.getAsBoolean();
  }
}
