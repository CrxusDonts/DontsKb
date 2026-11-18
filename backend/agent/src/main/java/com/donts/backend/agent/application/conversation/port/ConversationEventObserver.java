package com.donts.backend.agent.application.conversation.port;

import java.time.Duration;

/**
 * 会话增量事件的进程内唤醒订阅端口；事件序号与内容仍以数据库为准。
 */
public interface ConversationEventObserver {
  /**
   * 在第一次读取积压之前注册订阅，保留读取与等待之间到达的通知。
   *
   * @param conversationId 会话标识
   * @return 当前观察连接的等待句柄
   */
  Subscription register(String conversationId);

  /**
   * 单条观察连接的等待句柄。
   */
  interface Subscription extends AutoCloseable {
    /**
     * 等待下一次通知或超时。
     *
     * @param timeout 最长等待时间
     * @return 在超时前收到新通知时返回 {@code true}
     * @throws InterruptedException 等待线程被中断时抛出
     */
    boolean await(Duration timeout) throws InterruptedException;

    @Override
    void close();
  }
}
