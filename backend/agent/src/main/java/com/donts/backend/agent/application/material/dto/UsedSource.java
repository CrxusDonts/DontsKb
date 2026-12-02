package com.donts.backend.agent.application.material.dto;

/** 回答中已引用且有同修订阅读记录的材料，打开时使用冻结材料的原任务。
 *
 * @param sourceTaskId 冻结材料的来源任务标识
 * @param material 被引用版本的材料摘要
 */
public record UsedSource(String sourceTaskId, MaterialView material) {}
