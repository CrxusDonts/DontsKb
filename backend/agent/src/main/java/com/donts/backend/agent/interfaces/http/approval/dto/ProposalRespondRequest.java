package com.donts.backend.agent.interfaces.http.approval.dto;

import com.donts.backend.agent.application.approval.dto.UserInputAnswer;
import java.util.List;

/**
 * 用户提交向用户确认（user_input）答复的请求体。
 *
 * @param operationId 本次提交的 UUID 操作标识，重试复用原值
 * @param digest      必须匹配服务端不可变提案的 SHA-256 摘要
 * @param skipped     是否跳过本次确认由智能体自行决定
 * @param answers     按问题ID给出的答复列表（skipped=true 时可为空）
 */
public record ProposalRespondRequest(
    String operationId, String digest, boolean skipped, List<UserInputAnswer> answers) {}
