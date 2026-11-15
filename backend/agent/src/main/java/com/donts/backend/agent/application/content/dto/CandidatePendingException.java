package com.donts.backend.agent.application.content.dto;

/**
 * 存在未提交或无效候选时，模型自然语言结束不能使写作目标完成。
 */
public final class CandidatePendingException extends RuntimeException {}
