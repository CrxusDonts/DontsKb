package com.donts.backend.agent.application.skill.dto;

import lombok.Builder;

/**
 * 任务准入时冻结的技能摘要，随 CapabilitySnapshot 持久化。
 *
 * @param id 技能稳定标识（builtin:<name> 或用户 UUID）
 * @param name 技能名称
 * @param description 技能简介
 * @param builtin 是否为内置技能
 * @param revision 准入时的修订号
 * @param hasFiles 是否包含附带参考/脚本文件
 * @param pinned 是否由本次任务显式通过 skillIds 指定
 */
@Builder(toBuilder = true)
public record FrozenSkill(
    String id,
    String name,
    String description,
    boolean builtin,
    long revision,
    boolean hasFiles,
    boolean pinned) {}
