package com.donts.backend.agent.application.content.dto;

/**
 * 调用输入指纹及原始返回，恢复重放不得重新生成副作用。
 *
 * @param inputHash 规范化输入指纹
 * @param result    本调用不可变原始返回
 */
public record CandidateCall(String inputHash, String result) {}
