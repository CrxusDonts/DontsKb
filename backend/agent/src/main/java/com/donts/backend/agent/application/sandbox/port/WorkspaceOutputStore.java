package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import java.util.List;
import java.util.Optional;

/**
 * 任务工作区自动采集与主动发布版本化产物的持久化存储边界。
 */
public interface WorkspaceOutputStore {
  /**
   * 列出指定任务和目标修订下各路径的最新产物。
   *
   * @param ownerId 可信账号标识
   * @param taskId 任务标识
   * @param goalRevision 目标修订号
   * @return 产物视图列表
   */
  List<WorkspaceOutputView> list(String ownerId, String taskId, long goalRevision);

  /** 查找同一任务较早修订中已明确发布、与当前显式目标路径相符的最近版本。 */
  List<WorkspaceOutputView> publishedBefore(
      String ownerId, String taskId, long revision, List<String> paths);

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
   * 按账号归属与产物稳定标识查找最新工作区产物。
   *
   * @param ownerId 可信账号标识
   * @param outputId 产物记录标识
   * @return 匹配的产物视图
   */
  Optional<WorkspaceOutputView> findById(String ownerId, String outputId);

  /**
   * 按账号归属、来源任务与稳定标识查找最新工作区产物。
   *
   * @param ownerId 可信账号标识
   * @param taskId 来源任务标识
   * @param outputId 产物记录标识
   * @return 匹配的产物视图
   */
  Optional<WorkspaceOutputView> findById(String ownerId, String taskId, String outputId);

  /**
   * 按账号和来源任务读取产物的指定版本。
   *
   * @param ownerId 可信账号标识
   * @param taskId 来源任务标识
   * @param outputId 产物记录标识
   * @param version 产物版本号
   * @return 指定版本的不可变快照
   */
  Optional<WorkspaceOutputView> findByVersion(
      String ownerId, String taskId, String outputId, int version);

  /**
   * 在租约围栏内更新当前产物，并为新增的版本保存不可变快照。
   *
   * @param ownerId 可信账号标识
   * @param conversationId 所属会话标识
   * @param taskId 所属任务标识
   * @param goalRevision 目标修订号
   * @param sandboxRunId 产出该版本的沙箱运行标识
   * @param output 版本化产物视图
   * @return 实际写入的当前产物
   */
  WorkspaceOutputView upsert(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String sandboxRunId,
      WorkspaceOutputView output);
}
