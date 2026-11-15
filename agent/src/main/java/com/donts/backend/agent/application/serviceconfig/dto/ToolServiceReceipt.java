package com.donts.backend.agent.application.serviceconfig.dto;

/** 本人服务配置的幂等回执。
 * @param requestHash 请求指纹
 * @param view 原始安全响应
 */
public record ToolServiceReceipt(String requestHash, ToolServiceSettingsView view) {}
