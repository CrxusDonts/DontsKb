package com.donts.backend.agent.application.conversation.dto;

/**
 * 会话压缩边界消息（{@code kind = compaction_summary}）携带的压缩统计与指令元数据。
 *
 * @param compactedTurns 本次压缩涵盖的对话轮次数（至少为 1）
 * @param sourceChars 压缩前参与汇总的源文本字符数（非负）
 * @param summaryChars 生成的交接摘要字符数（至少为 1）
 * @param instruction 用户可选指定的保留重点说明，未填写时为 null
 */
public record ConversationCompactionMeta(
    int compactedTurns, int sourceChars, int summaryChars, String instruction) {}
