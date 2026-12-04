package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import java.util.Optional;

/** 会话级手动上下文压缩的单一职责持久化端口。 */
public interface ConversationCompactionStore {
  /**
   * 按幂等操作标识查找当前会话已提交的压缩记录。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @param operationId 客户端幂等操作标识
   * @return 命中的压缩记录，不存在时返回空
   */
  Optional<ConversationCompactionRecord> findByOperation(
      String ownerId, String conversationId, String operationId);

  /**
   * 查询指定会话最近一次已提交的上下文压缩记录。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 会话标识
   * @return 最近一次压缩记录，尚未压缩过时返回空
   */
  Optional<ConversationCompactionRecord> findLatest(String ownerId, String conversationId);

  /**
   * 在调用方已持有的会话锁与事务内，原子写入系统边界消息、压缩记录并推送 {@code message} SSE 事件。
   *
   * @param command 包含边界消息、压缩锚点与摘要正文的提交命令
   * @return 带权威创建时刻与单调事件序号的公开压缩结果视图
   */
  ConversationCompactionView saveWithMessage(SaveConversationCompactionCommand command);
}
