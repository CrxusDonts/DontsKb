package com.donts.backend.agent.application.sandbox.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * @param id        提供方实例ID，无凭据
 * @param operation 原随机创建身份
 * @param status    提供方安全状态
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record RemoteSandboxRef(String id, String operation, String status) {}
