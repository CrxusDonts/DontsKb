package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashSet;
import java.util.List;

/**
 * 与私人标题/标签分离的发布资料，所有公开下载均需显式选择。
 *
 * @param title            公开标题
 * @param slug             稳定文章路径
 * @param summary          摘要
 * @param tags             公开标签快照
 * @param pinned           是否置顶
 * @param coverAssetId     封面图片
 * @param downloadAssetIds 明确允许匿名下载的资源集合
 */
public record PostMetadata(
    String title,
    String slug,
    String summary,
    List<BlogTag> tags,
    boolean pinned,
    String coverAssetId,
    List<String> downloadAssetIds) {
  public PostMetadata {
    PublishingRules.text(title, 200, false);
    PublishingRules.slug(slug);
    PublishingRules.text(summary, 1000, true);
    if (tags == null
        || tags.size() > 20
        || downloadAssetIds == null
        || downloadAssetIds.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    tags = List.copyOf(tags);
    downloadAssetIds = List.copyOf(downloadAssetIds);
    if (new HashSet<>(tags.stream().map(BlogTag::slug).toList()).size() != tags.size()
        || new HashSet<>(downloadAssetIds).size() != downloadAssetIds.size()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (String id : downloadAssetIds) {
      PublishingRules.uuid(id);
    }
    if (coverAssetId != null) {
      PublishingRules.uuid(coverAssetId);
    }
  }

  /**
   * 公开标签与私人标签解耦。
   *
   * @param name 标签名称
   * @param slug 公开筛选路径
   */
  public record BlogTag(String name, String slug) {
    public BlogTag {
      PublishingRules.text(name, 50, false);
      PublishingRules.slug(slug);
    }
  }
}
