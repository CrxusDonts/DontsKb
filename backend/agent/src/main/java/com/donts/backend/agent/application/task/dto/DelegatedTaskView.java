package com.donts.backend.agent.application.task.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonInclude.Include;

/**
 * 父任务上展示的派生工作条目。
 *
 * @param id 分工的稳定标识
 * @param goal 分工目标
 * @param status running、succeeded、failed 或 cancelled
 * @param summary 完成摘要，可为空
 */
@JsonInclude(Include.ALWAYS)
public record DelegatedTaskView(String id, String goal, String status, String summary) {}
