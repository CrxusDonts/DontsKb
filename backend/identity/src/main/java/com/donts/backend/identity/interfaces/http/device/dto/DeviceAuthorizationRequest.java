package com.donts.backend.identity.interfaces.http.device.dto;

/**
 * 设备自报名称，不是账号或权限来源。
 *
 * @param displayName 1..100码点名称
 */
public record DeviceAuthorizationRequest(String displayName) {}
