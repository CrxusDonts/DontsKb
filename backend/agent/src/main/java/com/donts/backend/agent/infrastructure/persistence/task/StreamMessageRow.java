package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * One stored closed message.
 *
 * @param id stable message identifier
 * @param ordinal task-local position
 * @param content committed text
 */
public record StreamMessageRow(String id, long ordinal, String content) {}
