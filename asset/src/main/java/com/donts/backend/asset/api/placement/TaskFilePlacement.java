package com.donts.backend.asset.api.placement;

/**
 * 可信任务目录，不接收owner或任意对象键。
 * @param conversationId 会话
 * @param taskId 任务
 * @param area 材料角色
 * @param slotId 输入、run或checkpoint标识
 * @param relativePath 规范化相对路径
 */
public record TaskFilePlacement(
    String conversationId, String taskId, TaskFileArea area, String slotId, String relativePath)
    implements AssetPlacement {
  public TaskFilePlacement {
    conversationId = PlacementPaths.id(conversationId);
    taskId = PlacementPaths.id(taskId);
    slotId = PlacementPaths.id(slotId);
    if (area == null) {
      throw new IllegalArgumentException("Missing task area");
    }
    relativePath = PlacementPaths.path(relativePath);
  }
}
