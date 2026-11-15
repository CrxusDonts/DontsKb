package com.donts.backend.agent.application.approval.dto;

/**
 * 原生工具调用与产品授权结果的可信绑定，不进入公开 SSE。
 *
 * @param callId       框架原生工具调用标识，供可信恢复绑定使用
 * @param goalRevision 目标修订号，防止旧目标结果覆盖新目标
 * @param status       当前处理状态的稳定字符串编码
 * @param receipt      已执行操作的权威回执，未执行时为 null
 */
public record ProposalResolution(
    String callId, long goalRevision, String status, OperationReceipt receipt) {}
