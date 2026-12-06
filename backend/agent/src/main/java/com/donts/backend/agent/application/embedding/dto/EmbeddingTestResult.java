package com.donts.backend.agent.application.embedding.dto;

/**
 * 语义检索连接测试结果（严禁包含密钥或敏感上游回显）。
 *
 * @param ok 是否连通并返回合法向量
 * @param dimensions 上游返回的实际向量维度（失败时为空）
 * @param latencyMs 请求耗时（毫秒）
 * @param errorCode 失败时的安全分类错误码（成功时为空）
 */
public record EmbeddingTestResult(
    boolean ok, Integer dimensions, long latencyMs, String errorCode) {}
