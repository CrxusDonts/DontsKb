package com.donts.backend.agent.application.systemtools;

/** 4 个领域系统工具与领域执行器共享的参数字段名与常用展示标签常量。 */
final class SystemActionFields {
  /** 通用动作名字段。 */
  static final String ACTION = "action";

  /** 收集卡片标识字段。 */
  static final String CAPTURE_ID = "captureId";

  /** 知识文档标识字段。 */
  static final String DOCUMENT_ID = "documentId";

  /** 博客文章标识字段。 */
  static final String POST_ID = "postId";

  /** 收集列表视图过滤字段。 */
  static final String VIEW = "view";

  /** 收集卡片类型过滤字段。 */
  static final String KIND = "kind";

  /** 单标签过滤字段。 */
  static final String TAG = "tag";

  /** 标签名数组字段。 */
  static final String TAGS = "tags";

  /** 标签标识字段。 */
  static final String TAG_ID = "tagId";

  /** 标签标识数组字段。 */
  static final String TAG_IDS = "tagIds";

  /** 标签名称字段。 */
  static final String TAG_NAME = "tagName";

  /** 搜索关键词字段。 */
  static final String QUERY = "query";

  /** 发布状态过滤字段。 */
  static final String STATUS = "status";

  /** 分页游标字段。 */
  static final String CURSOR = "cursor";

  /** 单页返回条数上限字段。 */
  static final String LIMIT = "limit";

  /** 页码字段。 */
  static final String PAGE = "page";

  /** 每页条数字段。 */
  static final String PAGE_SIZE = "pageSize";

  /** 收集原始正文字段。 */
  static final String RAW_TEXT = "rawText";

  /** 收集来源链接字段。 */
  static final String SOURCE_URL = "sourceUrl";

  /** 标题字段。 */
  static final String TITLE = "title";

  /** 清空标题标志字段。 */
  static final String CLEAR_TITLE = "clearTitle";

  /** 初始追记字段。 */
  static final String ENTRY = "entry";

  /** 追记标识字段。 */
  static final String ENTRY_ID = "entryId";

  /** 追记正文字段。 */
  static final String BODY = "body";

  /** 单个附件标识字段。 */
  static final String ASSET_ID = "assetId";

  /** 附件标识数组字段。 */
  static final String ASSET_IDS = "assetIds";

  /** 置顶状态字段。 */
  static final String PINNED = "pinned";

  /** 归档状态字段。 */
  static final String ARCHIVED = "archived";

  /** 乐观锁基线修订号字段。 */
  static final String BASE_REVISION = "baseRevision";

  /** 目标历史修订号字段。 */
  static final String REVISION = "revision";

  /** 父文档标识字段。 */
  static final String PARENT_ID = "parentId";

  /** 同级排序位置字段。 */
  static final String POSITION = "position";

  /** 名称字段。 */
  static final String NAME = "name";

  /** 摘要或说明字段。 */
  static final String SUMMARY = "summary";

  /** 收藏状态字段。 */
  static final String FAVORITE = "favorite";

  /** 博客路径字段。 */
  static final String SLUG = "slug";

  /** 博客封面附件标识字段。 */
  static final String COVER_ASSET_ID = "coverAssetId";

  /** 清空封面标志字段。 */
  static final String CLEAR_COVER = "clearCover";

  /** 允许下载附件数组字段。 */
  static final String DOWNLOAD_ASSET_IDS = "downloadAssetIds";

  /** 分享链接过期时间字段。 */
  static final String EXPIRES_AT = "expiresAt";

  /** 工作区活动时间范围字段。 */
  static final String RANGE = "range";

  /** 工作区按日明细日期字段。 */
  static final String DATE = "date";

  /** 工作区活动时区字段。 */
  static final String TIME_ZONE = "timeZone";

  /** 界面外观主题字段。 */
  static final String THEME = "theme";

  /** 文档正文字体字段。 */
  static final String DOCUMENT_FONT = "documentFont";

  /** 文档正文宽度字段。 */
  static final String DOCUMENT_WIDTH = "documentWidth";

  /** 技能标识字段。 */
  static final String SKILL_ID = "skillId";

  /** 技能完整 Markdown 文本字段。 */
  static final String SKILL_MD = "skillMd";

  /** 启用状态字段。 */
  static final String ENABLED = "enabled";

  /** 变更预览：清空取值展示文案。 */
  static final String LABEL_CLEARED = "（清空）";

  /** 变更预览：标签展示文案。 */
  static final String LABEL_TAG = "标签";

  /** 变更预览：标题展示文案。 */
  static final String LABEL_TITLE = "标题";

  /** 变更预览：公开标签展示文案。 */
  static final String LABEL_PUBLIC_TAGS = "公开标签";

  private SystemActionFields() {}
}
