package com.donts.backend.application.activity.dto;

/** 账号模型请求的区间用量；全部未知时 knownTokens 为空。 */
public record ModelActivity(
    long modelRequests, Long knownTokens, long unknownRequests, String topModel) {}
