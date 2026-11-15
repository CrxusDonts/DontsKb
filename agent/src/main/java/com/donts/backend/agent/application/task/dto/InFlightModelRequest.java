package com.donts.backend.agent.application.task.dto;

/** 安全的当前模型派发状态，不包含地址或凭据。
 * @param requestId 已提交的请求标识
 * @param selectionRevision 派发时采用的会话选择修订
 * @param model 模型的非秘密身份
 */
public record InFlightModelRequest(
    String requestId, long selectionRevision, SafeModelIdentity model) {}
