package com.donts.backend.agent.application.schedule.dto;

/**
 * 在原会话行锁内领取的待触发计划。
 *
 * @param id 计划标识
 * @param ownerId 账号身份
 * @param conversationId 原会话
 * @param sessionDigest 授权设备摘要
 * @param version 待投递修订
 */
public record DueSchedule(
    String id, String ownerId, String conversationId, String sessionDigest, long version) {}
