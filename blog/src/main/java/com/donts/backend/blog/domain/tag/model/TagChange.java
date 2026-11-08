package com.donts.backend.blog.domain.tag.model;

import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 显式文章集合的批量CAS修改；不会改变已公开快照。
 *
 * @param slug        要更改的原标签路径
 * @param replacement 替代标签，null表示删除
 * @param posts       全部受影响文章与各自修订
 */
public record TagChange(String slug, BlogTag replacement, List<PostRevision> posts) {
  public TagChange {
    PublishingRules.slug(slug);
    if (posts == null || posts.isEmpty() || posts.size() > 1000) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Set<String> ids = new HashSet<>();
    for (PostRevision post : posts) {
      if (post == null || !ids.add(post.id())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    posts = List.copyOf(posts);
  }

  /**
   * @param id           文章归属标识
   * @param baseRevision 读取时的发布资料修订
   */
  public record PostRevision(String id, long baseRevision) {
    public PostRevision {
      PublishingRules.uuid(id);
      if (baseRevision < 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
  }
}
