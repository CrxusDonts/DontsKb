package com.donts.backend.capture.domain.repository;

import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureCreationReceipt;
import com.donts.backend.capture.domain.model.CaptureEntry;
import com.donts.backend.capture.domain.model.CaptureEntrySummary;
import com.donts.backend.capture.domain.model.CaptureListQuery;
import com.donts.backend.capture.domain.model.CapturePageCursor;
import com.donts.backend.capture.domain.model.CaptureStats;
import com.donts.backend.capture.domain.model.CaptureTag;
import com.donts.backend.capture.domain.model.CaptureTagCount;
import com.donts.backend.capture.domain.model.CaptureWithEntries;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * 收集卡片、附件、标签、追记与创建回执的持久化边界。
 */
public interface CaptureRepository {
  /**
   * 获取当前事务内的账号级串行化咨询锁；账号不存在时返回 false。
   */
  boolean lockOwner(String ownerId);

  /**
   * 查询客户端操作标识对应的幂等创建回执。
   */
  Optional<CaptureCreationReceipt> findCreation(String ownerId, String clientOperationId);

  /**
   * 写入幂等创建回执。
   */
  void recordCreation(
      String ownerId, String clientOperationId, String requestHash, String captureId, Instant now);

  /**
   * 插入新收集卡片及其初始附件和用户标签。
   */
  void insert(Capture capture);

  /**
   * 按归属读取卡片主体、附件与标签。
   */
  Optional<Capture> findOwned(String ownerId, String captureId);

  /**
   * 按归属读取卡片及其完整追记时间线。
   */
  Optional<CaptureWithEntries> findOwnedWithEntries(String ownerId, String captureId);

  /**
   * 基于基准修订原子更新卡片主表字段（标题/置顶/归档/回收状态/修订）。
   */
  boolean update(Capture capture, long baseRevision);

  /**
   * 仅从回收站永久删除卡片（依赖级联清理子表）。
   */
  boolean deleteTrashed(String ownerId, String captureId);

  /**
   * 查询列表页所需的有界卡片集合（不附带全量追记列表；追记计数与最新追记可由批查补充）。
   */
  List<Capture> listOwned(
      String ownerId,
      CaptureListQuery query,
      CapturePageCursor cursor,
      String searchPattern,
      int fetchLimit);

  /**
   * 统计卡片各视图计数。
   */
  CaptureStats stats(String ownerId);

  /**
   * 添加单个用户标签并保留其规范名称（若原为 AI 标签则升级为 user 标签），返回最终生效的标签列表。
   */
  List<CaptureTag> addUserTag(String ownerId, String captureId, String tagName, Instant now);

  /**
   * 移除卡片上任意来源（user 或 ai）的指定标签，返回移除数量。
   */
  int removeTag(String ownerId, String captureId, String tagName);

  /**
   * 原子替换卡片的 AI 标签链接，绝不修改或删除任何 origin='user' 标签。
   */
  void replaceAiTags(String ownerId, String captureId, List<String> aiTagNames, Instant now);

  /**
   * 列出当前账号活跃卡片下的高频标签及计数。
   */
  List<CaptureTagCount> listTagCounts(String ownerId, int limit);

  /**
   * 批量读取列表卡片的追记总数及末条追记，返回值以卡片标识为键，无追记的卡片没有对应项。
   */
  Map<String, CaptureEntrySummary> entrySummaries(String ownerId, List<String> captureIds);

  /**
   * 插入单条轻追记。
   */
  void insertEntry(CaptureEntry entry);

  /**
   * 更新单条归属轻追记正文。
   */
  boolean updateEntry(
      String ownerId, String captureId, String entryId, String body, Instant updatedAt);

  /**
   * 删除单条归属轻追记。
   */
  boolean deleteEntry(String ownerId, String captureId, String entryId);

  /**
   * 仅递增卡片修订与更新时刻，用于在标签/追记变更时维持版本单调。
   */
  boolean bumpRevision(String ownerId, String captureId, Instant updatedAt);
}
