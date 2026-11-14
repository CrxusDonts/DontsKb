package com.donts.backend.agent.infrastructure.persistence.content;

/**
 * 持久系统决议投影，不从模型文本推断决定来源。
 *
 * @param callId    断点对应的工具调用
 * @param inputHash 可信决议来源标记
 * @param reason    安全结构化诊断
 */
public record CandidateDecisionRow(String callId, String inputHash, String reason) {}
