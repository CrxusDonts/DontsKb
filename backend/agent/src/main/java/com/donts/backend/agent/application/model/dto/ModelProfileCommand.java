package com.donts.backend.agent.application.model.dto;

import java.util.Set;
import lombok.Builder;

/**
 * 模型版本写入。
 * @param baseRevision baseRevision 的值
 * @param enabled enabled 的值
 * @param maxOutputTokens maxOutputTokens 的值
 * @param contextWindowTokens 可选显式上下文窗口上限，留空按模型族自动推断
 * @param modelName modelName 的值
 * @param providerId 所属服务商
 * @param name name 的值
 * @param operationId operationId 的值
 * @param reasoningEffort reasoningEffort 的值
 * @param reasoningSummary reasoningSummary 的值
 * @param requestTimeoutSeconds requestTimeoutSeconds 的值
 * @param supportsVision 是否声明支持图片，null 表示未知
 * @param supportedEfforts supportedEfforts 的值
 */
@Builder(toBuilder = true)
public record ModelProfileCommand(
    String operationId,
    Long baseRevision,
    String name,
    String providerId,
    String modelName,
    Boolean enabled,
    Boolean reasoningSummary,
    String reasoningEffort,
    Integer maxOutputTokens,
    Integer contextWindowTokens,
    Integer requestTimeoutSeconds,
    Set<String> supportedEfforts,
    Boolean supportsVision) {}
