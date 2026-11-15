package com.donts.backend.agent.application.task.dto;

/**
 * One complete, bounded visible message.
 *
 * @param id stable message identifier
 * @param text committed message text
 */
public record StreamMessageView(String id, String text) {}
