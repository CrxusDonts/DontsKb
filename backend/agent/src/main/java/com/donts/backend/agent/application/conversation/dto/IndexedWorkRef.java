package com.donts.backend.agent.application.conversation.dto;

/**
 * 会话内已登记的引用。
 *
 * @param id 引用索引行标识
 * @param summary 可读引用摘要
 */
public record IndexedWorkRef(String id, WorkRefSummary summary) {}
