package com.donts.backend.agent.infrastructure.engine.delegation;

import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import io.agentscope.core.model.Model;
import java.util.function.BooleanSupplier;

/**
 * 单次委派工具调用绑定的不可变父上下文。
 *
 * @param lease 父运行租约
 * @param snapshot 父任务冻结的工具能力快照
 * @param control 父取消与截止时刻控制
 * @param model 共享父预算的派生模型
 * @param modelOptions 本轮模型请求超时选项
 * @param visionSupported 当前会话模型是否支持图片输入
 */
record DelegatedInvocation(
    RunLease lease,
    CapabilitySnapshot snapshot,
    RunControl control,
    Model model,
    ModelExecutionOptions modelOptions,
    BooleanSupplier visionSupported) {}
