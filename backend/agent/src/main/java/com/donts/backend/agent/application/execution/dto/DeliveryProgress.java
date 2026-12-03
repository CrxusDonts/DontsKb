package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.agent.domain.task.model.DeliveryVerdict;

/**
 * 当前阶段能否结束，以及已经流出的候选答复是否需要撤回。
 *
 * @param verdict 基于已提交事实的裁决
 * @param retryInstruction 本轮可执行的补做指令
 * @param blockerCode 必须停止的原因
 * @param discardCandidate 当前候选答复含未核实的材料引用
 */
public record DeliveryProgress(
    DeliveryVerdict verdict,
    String retryInstruction,
    String blockerCode,
    boolean discardCandidate) {}
