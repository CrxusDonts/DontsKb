package com.donts.backend.agent.application.task.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;
import lombok.Builder;

/**
 * 派生子任务轨迹步骤关联的冻结材料摘要，与公开 OpenAPI {@code AgentDelegatedTaskMaterial} 对齐。
 *
 * @param id 冻结材料 UUID 标识
 * @param title 材料标题
 * @param documentId 若来源于知识文档则为文档 UUID，否则为空
 * @param captureId 若来源于收集条目则为收集 UUID，否则为空
 * @param revision 冻结时的来源修订号
 * @param characters 材料正文的字符总数
 */
@Builder
@JsonInclude(Include.ALWAYS)
public record DelegatedTaskMaterialView(
    String id, String title, String documentId, String captureId, long revision, int characters) {}
