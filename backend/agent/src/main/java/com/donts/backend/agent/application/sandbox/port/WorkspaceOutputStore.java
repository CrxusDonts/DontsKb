package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.util.List;
import java.util.Optional;

/**
 * 任务工作区自动采集与主动发布版本化产物的持久化存储边界。
 */
public interface WorkspaceOutputStore {
  /**
   * 列出指定任务与目标修订下的全部工作区产物。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 产物视图列表
   */
  List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision);

  /**
   * 按相对路径查找当前任务目标修订下的产物视图。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @param relativePath 相对工作区路径
   * @return 匹配的产物视图
   */
  Optional<WorkspaceOutputView> findByPath(
      String ownerId, String taskId, long goalRevision, String relativePath);

  /**
   * 按账号归属与产物稳定标识查找工作区产物（用于跨任务打开引用与恢复至沙箱）。
   *
   * @param ownerId 可信账号标识
   * @param outputId 产物记录标识
   * @return 匹配的产物视图
   */
  Optional<WorkspaceOutputView> findById(String ownerId, String outputId);

  /**
   * 按账号归属、来源任务与产物稳定标识跨目标修订查找工作区产物。
   *
   * @param ownerId 可信账号标识
   * @param taskId 来源任务标识
   * @param outputId 产物记录标识
   * @return 匹配的产物视图
   */
  Optional<WorkspaceOutputView> findById(String ownerId, String taskId, String outputId);

  /**
   * 幂等写入或按版本号更新工作区产物元数据。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 所属会话标识
   * @param taskId 所属任务标识
   * @param goalRevision 目标修订号
   * @param sandboxRunId 产出该版本的沙箱运行标识
   * @param output 版本化产物视图
   */
  void upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output);
}
