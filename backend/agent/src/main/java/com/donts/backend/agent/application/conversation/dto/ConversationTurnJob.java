package com.donts.backend.agent.application.conversation.dto;

import lombok.Builder;

/**
 * 持久化异步首轮；只保存不可逆设备会话引用。
 *
 * @param id 队列标识
 * @param ownerId 账号标识
 * @param conversationId 会话标识
 * @param messageId 受理消息标识
 * @param operationId 操作标识
 * @param requestFingerprint 请求指纹
 * @param sessionDigest 不可逆设备会话引用
 * @param content 用户正文
 * @param originalSelectionRevision 请求携带的选择修订
 * @param selectionRevision 受理时冻结的选择修订
 * @param bindingJson 不含密钥的模型选择和选项
 * @param sequence 受理事件序号
 * @param status 队列状态
 * @param leaseToken 领取租约标识
 */
@Builder
public record ConversationTurnJob(
    String id,
    String ownerId,
    String conversationId,
    String messageId,
    String operationId,
    String requestFingerprint,
    String sessionDigest,
    String content,
    Long originalSelectionRevision,
    long selectionRevision,
    String bindingJson,
    long sequence,
    String status,
    String leaseToken) {
  @Override
  public String toString() {
    return "ConversationTurnJob[id=" + id + ", session=REDACTED]";
  }
}
