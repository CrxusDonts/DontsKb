package com.donts.backend.agent.infrastructure.events;

import com.donts.backend.agent.application.conversation.port.ConversationEventObserver;
import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import org.springframework.stereotype.Component;

/**
 * 进程内唤醒提示；事件与续传序号仍以数据库为准。
 */
@Component
public class EventSignal implements ConversationEventObserver {
  /**
   * 仅保留有观察者的会话通道，最后一位观察者注销即移除。
   */
  private final ConcurrentHashMap<String, Channel> channels = new ConcurrentHashMap<>();

  /**
   * 在第一次读取积压之前注册，保留读取与等待之间到达的通知。
   */
  @Override
  public Subscription register(String id) {
    Channel channel =
        channels.compute(
            id,
            (_, current) -> {
              Channel value = current == null ? new Channel() : current;
              value.observers++;
              return value;
            });
    synchronized (channel) {
      return new Subscription(id, channel, channel.version);
    }
  }

  /**
   * 同一会话的突发通知合并，每个观察者都能看到版本变化。
   */
  public void signal(String id) {
    Channel channel = channels.get(id);
    if (channel != null) {
      synchronized (channel) {
        channel.version++;
        channel.notifyAll();
      }
    }
  }

  private static final class Channel {
    /**
     * 通知版本是通道的合并许可，不累计逐事件队列。
     */
    private long version;

    /**
     * 注册数量由 channels.compute 串行维护。
     */
    private int observers;
  }

  /**
   * 单条观察连接的等待游标与关闭状态。
   */
  public final class Subscription implements ConversationEventObserver.Subscription {
    /**
     * 所属通道的会话标识。
     */
    private final String id;

    /**
     * 共享通知监视器，等待时不持有数据库事务。
     */
    private final Channel channel;

    /**
     * 本连接已消费的通知版本。
     */
    private long observed;

    /**
     * 关闭会唤醒等待者，关闭后不再消费通知。
     */
    private boolean closed;

    private Subscription(String id, Channel channel, long observed) {
      this.id = id;
      this.channel = channel;
      this.observed = observed;
    }

    @Override
    public boolean await(Duration timeout) throws InterruptedException {
      long remaining = timeout.toNanos();
      long deadline = System.nanoTime() + remaining;
      synchronized (channel) {
        while (!closed && observed == channel.version && remaining > 0) {
          TimeUnit.NANOSECONDS.timedWait(channel, remaining);
          remaining = deadline - System.nanoTime();
        }
        if (closed || observed == channel.version) {
          return false;
        }
        observed = channel.version;
        return true;
      }
    }

    @Override
    public void close() {
      synchronized (channel) {
        if (closed) {
          return;
        }
        closed = true;
        channel.notifyAll();
      }
      channels.computeIfPresent(id, (_, current) -> --current.observers == 0 ? null : current);
    }
  }
}
