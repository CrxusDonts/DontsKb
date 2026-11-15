package com.donts.backend.agent.application.codeartifact.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

/**
 * @param operationId 正式发布操作
 * @param artifactId  作品
 * @param version     不可变版本
 * @param taskId      来源任务
 * @param committedAt 提交时刻
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactReceipt(
    String operationId, String artifactId, int version, String taskId, Instant committedAt) {}
