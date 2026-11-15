package com.donts.backend.agent.interfaces.http.approval.dto;

/**
 * 审批只接受提案摘要与操作身份，不允许客户端重组写入命令。
 *
 * @param operationId 本次决定或核实的 UUID 操作标识，重试复用原值
 * @param digest      必须匹配服务端不可变提案的 SHA-256 摘要
 */
public record ProposalDecisionRequest(String operationId, String digest) {}
