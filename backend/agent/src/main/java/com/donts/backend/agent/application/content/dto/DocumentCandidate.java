package com.donts.backend.agent.application.content.dto;

import lombok.Builder;

/**
 * 当前候选头；各版本与工具调用结果在存储中独立不可变保存。
 *
 * @param id           稳定候选身份
 * @param ownerId      可信所属账号
 * @param taskId       所属任务身份
 * @param goalRevision 冻结的目标修订
 * @param targetKey    本人文档或新建槽位
 * @param version      候选当前版本
 * @param state        权威候选状态
 * @param inputHash    规范化输入指纹
 * @param errorHash    内容和诊断的重复错误指纹
 * @param attempts     已累计候选尝试次数
 * @param payload      冻结的完整原生批准输入
 * @param view         返回模型的原始结果
 * @param proposalId   已绑定的正式提案身份
 * @param abandonReason 显式放弃时保存的说明
 */
@Builder(toBuilder = true)
public record DocumentCandidate(
    String id,
    String ownerId,
    String taskId,
    long goalRevision,
    String targetKey,
    int version,
    CandidateState state,
    String inputHash,
    String errorHash,
    int attempts,
    String payload,
    CandidateView view,
    String proposalId,
    String abandonReason) {}
