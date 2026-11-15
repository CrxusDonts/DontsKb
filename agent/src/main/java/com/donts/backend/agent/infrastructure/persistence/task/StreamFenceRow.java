package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * Minimal locked state needed to append a stream fragment.
 *
 * @param id task identifier
 * @param conversationId owning conversation
 * @param thinkingBytes accumulated thinking bytes
 */
public record StreamFenceRow(String id, String conversationId, int thinkingBytes) {}
