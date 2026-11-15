package com.donts.backend.agent.application.content.dto;

import lombok.Builder;

/**
 * 权威预览中一个实际变化块的有界摘录，不代替完整原生diff。
 * @param blockId 服务端稳定块身份
 * @param type 实际原生节点类型，缺失证据时为空
 * @param change added、removed、modified或moved
 * @param beforeText 改动位置附近的原文摘录
 * @param afterText 改动位置附近的候选摘录
 * @param textTruncated 摘录是否省略了块内其他文字
 */
@Builder
public record VerifiedCandidateBlock(
    String blockId,
    String type,
    String change,
    String beforeText,
    String afterText,
    boolean textTruncated) {}
