package com.donts.backend.capture.infrastructure.persistence.workflow;

/**
 * 私有预览或成功回执的数据库载荷，不能直接作为 HTTP 响应。
 *
 * @param requestHash 规范化请求或确认摘要
 * @param payloadJson 完整冻结的有类型载荷
 */
public record CaptureWorkflowRow(String requestHash, String payloadJson) {}
