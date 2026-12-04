package com.donts.backend.agent.application.content.dto;

import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

/**
 * 可信工具名称提供mode；模型只提交候选输入与CAS条件。
 *
 * @param mode            可信工具名称决定的新建或修改类型
 * @param documentId      目标文章身份
 * @param baseRevision    已读取的正文修订
 * @param title           拟用标题，修改时可缺省
 * @param format          明确的markdown或native模式
 * @param body            原始完整候选正文
 * @param operations      结构化原生操作数组
 * @param candidateId     现有候选身份，首次缺省
 * @param expectedVersion 修改候选前必须匹配的版本
 * @param segment 本段编辑及剩余工作；单次编辑为空
 */
@Builder
public record CandidateCommand(
    CandidateMode mode,
    String documentId,
    Long baseRevision,
    String title,
    String format,
    Object body,
    Object operations,
    String candidateId,
    Integer expectedVersion,
    @JsonInclude(JsonInclude.Include.NON_NULL) EditSegment segment) {}
