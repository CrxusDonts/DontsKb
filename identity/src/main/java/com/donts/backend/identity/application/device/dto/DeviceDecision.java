package com.donts.backend.identity.application.device.dto;

/**
 * 可信账号完成的授权决定。
 *
 * @param status approved或denied
 */
public record DeviceDecision(String status) {}
