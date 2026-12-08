package com.donts.backend.capture.api;

import com.donts.backend.capture.api.dto.CaptureDetail;
import com.donts.backend.capture.api.dto.CaptureListPageView;
import com.donts.backend.capture.api.dto.CaptureStatsSummary;
import com.donts.backend.capture.api.dto.CaptureTagCountItem;
import com.donts.backend.capture.api.dto.CreateCaptureCommand;
import com.donts.backend.capture.api.dto.ListCapturesQuery;
import com.donts.backend.capture.api.dto.PromoteCaptureCommand;
import com.donts.backend.capture.api.dto.PromotedDocument;
import com.donts.backend.capture.api.dto.UpdateCaptureCommand;
import java.util.List;

/**
 * 收集箱跨模块管理公共契约：所有操作严格按可信归属账号隔离，且只暴露安全可逆写操作（不暴露物理永久删除）。
 */
public interface CaptureManageApi {
  /**
   * 按视图/分类/标签/关键字与游标分页列出归属收集卡片。
   *
   * @param ownerId 可信账号标识
   * @param query   查询条件；为 null 时按默认视图与默认页大小查询
   * @return 游标分页结果
   */
  CaptureListPageView list(String ownerId, ListCapturesQuery query);

  /**
   * 统计归属收集箱各视图下的卡片数量。
   *
   * @param ownerId 可信账号标识
   * @return 各视图计数汇总
   */
  CaptureStatsSummary stats(String ownerId);

  /**
   * 读取单张归属卡片的完整详情（含追记、标签、网页快照与 AI 理解状态，允许读取回收站卡片以便恢复前核对）。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @return 完整卡片详情
   */
  CaptureDetail get(String ownerId, String captureId);

  /**
   * 列出当前账号活跃收集卡片的标签及使用次数（按次数降序）。
   *
   * @param ownerId 可信账号标识
   * @return 标签统计列表
   */
  List<CaptureTagCountItem> listTags(String ownerId);

  /**
   * 创建新的收集卡片（支持纯文本笔记与网页链接卡片）。
   *
   * @param ownerId 可信账号标识
   * @param command 创建参数
   * @return 创建后的卡片详情
   */
  CaptureDetail create(String ownerId, CreateCaptureCommand command);

  /**
   * 局部更新活跃收集卡片的标题、置顶或归档状态（支持可选 baseRevision 乐观锁）。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param command   局部更新参数
   * @return 更新后的卡片详情
   */
  CaptureDetail update(String ownerId, String captureId, UpdateCaptureCommand command);

  /**
   * 向活跃收集卡片追加一条轻追记。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param body      追记正文
   * @return 更新后的卡片详情
   */
  CaptureDetail addEntry(String ownerId, String captureId, String body);

  /**
   * 修改活跃收集卡片中的指定追记正文。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param entryId   追记标识
   * @param body      新追记正文
   * @return 更新后的卡片详情
   */
  CaptureDetail updateEntry(String ownerId, String captureId, String entryId, String body);

  /**
   * 删除活跃收集卡片中的指定追记。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param entryId   追记标识
   * @return 更新后的卡片详情
   */
  CaptureDetail deleteEntry(String ownerId, String captureId, String entryId);

  /**
   * 为活跃收集卡片添加用户标签。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param tagName   标签名称
   * @return 更新后的卡片详情
   */
  CaptureDetail addTag(String ownerId, String captureId, String tagName);

  /**
   * 从活跃收集卡片移除指定标签。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param tagName   标签名称
   * @return 更新后的卡片详情
   */
  CaptureDetail removeTag(String ownerId, String captureId, String tagName);

  /**
   * 将收集卡片软删除移入回收站（可逆）。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @return 更新后的卡片详情
   */
  CaptureDetail trash(String ownerId, String captureId);

  /**
   * 从回收站恢复收集卡片。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @return 恢复后的卡片详情
   */
  CaptureDetail restore(String ownerId, String captureId);

  /**
   * 将活跃收集卡片沉淀为知识库正式页面。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @param command   可选目标标题、父页面、位置与幂等操作标识
   * @return 新建知识库页面信息
   */
  PromotedDocument promote(String ownerId, String captureId, PromoteCaptureCommand command);

  /**
   * 重新调度带来源链接的活跃收集卡片网页快照抓取。
   *
   * @param ownerId   可信账号标识
   * @param captureId 卡片标识
   * @return 更新后的卡片详情
   */
  CaptureDetail refreshSnapshot(String ownerId, String captureId);
}
