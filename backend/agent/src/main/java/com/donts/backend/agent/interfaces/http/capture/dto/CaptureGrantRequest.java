package com.donts.backend.agent.interfaces.http.capture.dto;

/**
 * 为当前设备会话申请有时限的收集授权。
 *
 * @param operationId 本次授权的 UUID 幂等标识
 * @param seconds     申请有效期，单位秒，允许 60–3600 秒
 */
public record CaptureGrantRequest(String operationId, int seconds) {}
