package com.donts.backend.agent.application.conversation.dto;

/**
 * 会话内已登记的引用，携带会话级永久短句柄（如 {@code m1}/{@code d2}）。
 *
 * @param id 引用索引行标识
 * @param handle 会话内永久单调短句柄，历史测试或无句柄数据时可为空
 * @param summary 可读引用摘要
 */
public record IndexedWorkRef(String id, String handle, WorkRefSummary summary) {}
