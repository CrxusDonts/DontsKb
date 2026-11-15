package com.donts.backend.agent.application.task.dto;

/**
 * A typed fragment within an ordered committed stream batch.
 *
 * @param kind text or thinking
 * @param text fragment content
 */
public record DeltaPart(String kind, String text) {}
