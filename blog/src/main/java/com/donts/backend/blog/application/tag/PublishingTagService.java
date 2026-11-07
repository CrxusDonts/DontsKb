package com.donts.backend.blog.application.tag;

import com.donts.backend.blog.domain.model.PostMetadata;
import com.donts.backend.blog.domain.model.PostMetadata.BlogTag;
import com.donts.backend.blog.domain.model.PostRecord;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Page;
import com.donts.backend.blog.domain.tag.model.ManagementTag;
import com.donts.backend.blog.domain.tag.model.TagChange;
import com.donts.backend.blog.domain.tag.repository.TagCatalog;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PublishingTagService {
  /**
   * 与发布/草稿保存相同的owner锁和资料仓储。
   */
  private final PublishingRepository posts;

  /**
   * 完整聚合与SQL筛选后分页。
   */
  private final TagCatalog catalog;

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public PageResult<ManagementTag> list(String owner, String query, int page, int pageSize) {
    if (query == null || page < 1 || page > 100000 || pageSize < 1 || pageSize > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = query.strip();
    PublishingRules.text(normalized, 100, true);
    Page<ManagementTag> result = catalog.list(owner, normalized, page, pageSize);
    return new PageResult<>(result.items(), result.total(), result.page(), result.pageSize());
  }

  @Transactional
  public List<PostRecord> change(String owner, TagChange input) {
    if (input == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    posts.lockOwner(owner);
    // 1. 所有文章的归属、修订与原标签先通过；最后一项失败也不能留下前面的部分改动。
    List<PostRecord> changed = new ArrayList<>();
    for (TagChange.PostRevision requested : input.posts()) {
      PostRecord current =
          posts
              .post(owner, requested.id())
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      if (current.revision() != requested.baseRevision()
          || current.metadata().tags().stream().noneMatch(tag -> tag.slug().equals(input.slug()))) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      changed.add(changedDraft(current, input));
    }
    // 2. 仅保存当前草稿与修订；已发布内容和媒体清单保持原不可变快照，旧预览因CAS失效。
    for (PostRecord post : changed) {
      posts.savePost(post);
    }
    return List.copyOf(changed);
  }

  /**
   * 重命名、合并或删除草稿标签时保持标签顺序，并保留已发布版本指针。
   */
  private PostRecord changedDraft(PostRecord current, TagChange input) {
    Map<String, BlogTag> tags = new LinkedHashMap<>();
    for (BlogTag tag : current.metadata().tags()) {
      BlogTag replacement =
          tag.slug().equals(input.slug())
                  || input.replacement() != null && tag.slug().equals(input.replacement().slug())
              ? input.replacement()
              : tag;
      if (replacement != null) {
        tags.put(replacement.slug(), replacement);
      }
    }
    PostMetadata metadata = current.metadata();
    PostMetadata updated =
        new PostMetadata(
            metadata.title(),
            metadata.slug(),
            metadata.summary(),
            new ArrayList<>(tags.values()),
            metadata.pinned(),
            metadata.coverAssetId(),
            metadata.downloadAssetIds());
    return new PostRecord(
        current.id(),
        current.ownerId(),
        current.siteId(),
        current.sourceDocumentId(),
        Math.addExact(current.revision(), 1),
        updated,
        current.currentVersionId(),
        current.fixedSlug(),
        current.publishedAt());
  }
}
