package com.donts.backend.agent.application.approval.dto;

import java.time.Instant;
import lombok.Builder;

/**
 * 账号默认 Agent 审批模式设置视图。
 *
 * @param defaultMode 新对话默认审批模式（default | bypass）
 * @param revision 乐观锁版本号
 * @param updatedAt 最近更新时间，未初始化时为 null
 */
@Builder(toBuilder = true)
public record ApprovalSettingsView(String defaultMode, long revision, Instant updatedAt) {}
