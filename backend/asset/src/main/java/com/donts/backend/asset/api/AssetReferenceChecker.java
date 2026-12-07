package com.donts.backend.asset.api;

/**
 * 跨业务模块附件引用检查扩展点。
 *
 * <p>数据库移除外键后，由应用编排层实现本接口并在删除孤儿附件前核实是否仍被其他业务表引用。
 */
public interface AssetReferenceChecker {
  /**
   * 判断指定账号下的附件是否仍被任意业务表引用。
   *
   * @param ownerId 所属账号标识
   * @param assetId 附件标识
   * @return 仍存在引用时返回 {@code true}
   */
  boolean isReferenced(String ownerId, String assetId);
}
