package com.donts.backend.agent.application.capture.port;

import com.donts.backend.agent.application.capture.dto.CaptureGrantView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;

/**
 * 会话级收集自动授权的持久化端口。
 */
public interface CaptureGrantStore {
  /**
   * 列出当前会话下可见的收集授权记录。
   *
   * @param session 可信设备会话引用
   * @param conversation 会话标识
   * @return 授权列表
   */
  List<CaptureGrantView> list(SessionReference session, String conversation);

  /**
   * 为当前设备会话幂等授予有界收集权限。
   *
   * @param session 可信设备会话引用
   * @param conversation 会话标识
   * @param operation 幂等操作标识
   * @param seconds 授权有效秒数
   * @return 创建或命中的授权视图
   */
  CaptureGrantView grant(
      SessionReference session, String conversation, String operation, int seconds);

  /**
   * 撤销指定收集授权记录。
   *
   * @param session 可信设备会话引用
   * @param id 授权标识
   */
  void revoke(SessionReference session, String id);

  /**
   * 在当前运行租约对应的会话与设备范围内锁定一条仍有效的收集授权。
   *
   * @param lease 当前运行租约
   * @return 有效授权标识，不存在时返回空
   */
  Optional<String> lockActive(RunLease lease);
}
