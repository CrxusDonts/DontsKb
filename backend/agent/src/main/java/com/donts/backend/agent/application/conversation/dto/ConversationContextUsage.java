package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/**
 * 服务端权威计算的会话上下文窗口容量、当前占用与可压缩状态视图。
 *
 * @param usedTokens 当前上下文总占用 token 数（等于分项之和）
 * @param meterMaxTokens 上下文环形计量表分母，与 {@code hardWindowTokens} 一致（tokens）
 * @param hardWindowTokens 生效的模型硬上下文窗口上限（tokens）
 * @param triggerTokens 任务内 L2 主动压缩触发阈值（tokens）
 * @param reservedOutputTokens 为单次模型响应预留的输出 token 预算
 * @param windowSource 窗口上限来源编码（configured | inferred | default）
 * @param estimationMode 占用计量模式（exact | estimated）
 * @param modelName 当前生效的模型名称，尚未配置会话或账号默认模型时为 null
 * @param historyTurns 当前历史窗口保留的完整对话轮次数
 * @param historyOmitted 因窗口预算省略的早期对话轮次数
 * @param compactableTurns 距上次压缩锚点后新增的可压缩终态对话轮次数
 * @param canCompact 当前是否允许发起手动上下文压缩
 * @param compactDisabledReason 不可压缩时的中文原因说明，可压缩时为 null
 * @param breakdown 各部分上下文 token 拆解明细
 * @param lastCompaction 最近一次已提交的会话压缩摘要指标，尚未压缩过时为 null
 * @param promptCache 会话内已结算模型请求的真实 Prompt 缓存命中统计，尚无有效已结算请求时为 null
 */
@Builder(toBuilder = true)
public record ConversationContextUsage(
    int usedTokens,
    int meterMaxTokens,
    int hardWindowTokens,
    int triggerTokens,
    int reservedOutputTokens,
    String windowSource,
    String estimationMode,
    String modelName,
    int historyTurns,
    int historyOmitted,
    int compactableTurns,
    boolean canCompact,
    String compactDisabledReason,
    ConversationContextBreakdown breakdown,
    ConversationLastCompactionView lastCompaction,
    ConversationPromptCacheUsage promptCache) {}
