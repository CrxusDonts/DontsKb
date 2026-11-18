package com.donts.backend.agent.application.approval.dto;

/**
 * 预先准备的提案正文引用。
 *
 * @param id 预留提案 ID
 * @param digest 正文摘要
 * @param assetId 超出内联限制时的私有附件标识
 */
public record PreparedProposalBody(String id, String digest, String assetId) {}
