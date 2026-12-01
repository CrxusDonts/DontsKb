package com.donts.backend.agent.infrastructure.persistence.task;

/**
 * 单次调用的输入顺序及已分配条目记录。
 *
 * @param fingerprint 有序分工指纹
 * @param childIds 成员标识数组的 JSON 表示
 */
public record DelegationCall(String fingerprint, String childIds) {}
