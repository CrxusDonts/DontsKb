package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * Identity and digest of an already committed stream batch.
 *
 * @param taskId owning task
 * @param ownerId owning user
 * @param runId owning run
 * @param goalRevision owning goal revision
 * @param ordinal ordered position within the run
 * @param inputSha256 digest of the accepted input
 */
public record StreamBatchRow(
    String taskId,
    String ownerId,
    String runId,
    long goalRevision,
    long ordinal,
    String inputSha256) {}
