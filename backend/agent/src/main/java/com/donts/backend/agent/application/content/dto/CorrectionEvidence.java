package com.donts.backend.agent.application.content.dto;

/**
 * 服务端持久化的内容和结构化诊断指纹。
 * @param sourceHash 输入和诊断的稳定指纹
 * @param diagnosticsHash 结构化诊断指纹
 */
public record CorrectionEvidence(String sourceHash, String diagnosticsHash) {}
