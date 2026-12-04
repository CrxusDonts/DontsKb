package com.donts.backend.agent.application.material.port;

import com.donts.backend.agent.application.material.dto.ExecutionResultContent;
import java.util.Optional;

/**
 * 按可信账号归属只读回读历史执行结果正文的端口，供详情查询在任务结束后安全读取超长产出。
 */
public interface ExecutionResultReader {
  /**
   * 按可信账号、任务标识、目标修订与引用标识读取至多 {@code maxBytes} 字节的 UTF-8 正文。
   * 结果不存在、已过期或底层临时对象不可用时返回空，不抛出未受控异常中断详情视图。
   *
   * @param ownerId 可信账号标识
   * @param taskId 所属任务标识
   * @param goalRevision 所属目标修订
   * @param ref 不透明执行结果引用 UUID
   * @param maxBytes 本次允许读取的最大 UTF-8 字节数（必须大于 0）
   * @return 读取到的正文与截断标记；不可用时返回空
   */
  Optional<ExecutionResultContent> readOwnedPrefix(
      String ownerId, String taskId, long goalRevision, String ref, int maxBytes);
}
