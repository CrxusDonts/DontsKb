package com.donts.backend.asset.domain.model;

import com.donts.backend.asset.api.placement.ArtifactFilePlacement;
import com.donts.backend.asset.api.placement.AssetPlacement;
import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/** 从可信身份与受控位置生成对象键，不提供任意key入口。 */
public final class AssetObjectKeys {
  /** 随机独立附件对象键前缀。 */
  public static final String RANDOM_OBJECT_KEY_PREFIX = "objects/";

  private static final String AGENT_PREFIX = "agent/";
  private static final String CONVERSATIONS_SEGMENT = "conversations/";
  private static final String TASKS_SEGMENT = "/tasks/";
  private static final String ARTIFACTS_SEGMENT = "artifacts/";
  private static final String VERSIONS_SEGMENT = "/versions/v";
  private static final String TEMPORARY_TASK_KEY_SUFFIX_PATTERN =
      "[a-f0-9-]{36}"
          + TASKS_SEGMENT
          + "[a-f0-9-]{36}/("
          + TaskFileArea.SNAPSHOTS.getCode()
          + "|"
          + TaskFileArea.RUNS.getCode()
          + ")/[a-f0-9-]{36}/.+";

  private AssetObjectKeys() {}

  public static String key(String owner, AssetPlacement placement) {
    try {
      String prefix = AGENT_PREFIX + PlacementPaths.id(owner) + "/";
      if (placement instanceof TaskFilePlacement task) {
        return prefix
            + CONVERSATIONS_SEGMENT
            + task.conversationId()
            + TASKS_SEGMENT
            + task.taskId()
            + "/"
            + task.area().getCode()
            + "/"
            + task.slotId()
            + "/"
            + task.relativePath();
      }
      if (placement instanceof ArtifactFilePlacement artifact) {
        return prefix
            + ARTIFACTS_SEGMENT
            + artifact.artifactId()
            + VERSIONS_SEGMENT
            + artifact.version()
            + "/"
            + artifact.area().getCode()
            + "/"
            + artifact.relativePath();
      }
      throw new IllegalArgumentException("Missing placement");
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 校验对象键是否符合指定归属者的临时运行或检查点目录规范。
   *
   * @param owner 可信服务端归属身份
   * @param objectKey 对象存储键
   * @return 符合临时目录规范时返回 true
   */
  public static boolean isTemporaryTaskKey(String owner, String objectKey) {
    if (objectKey == null) {
      return false;
    }
    try {
      String prefix = AGENT_PREFIX + PlacementPaths.id(owner) + "/" + CONVERSATIONS_SEGMENT;
      return objectKey.startsWith(prefix)
          && objectKey.substring(prefix.length()).matches(TEMPORARY_TASK_KEY_SUFFIX_PATTERN);
    } catch (IllegalArgumentException invalid) {
      return false;
    }
  }
}
