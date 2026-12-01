package com.donts.backend.blog.api;

import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.HashSet;
import java.util.List;

/** 只根据当前文章的文本生成供用户编辑的公开资料。 */
public interface PublishingMetadataSuggestions {
  Suggestion suggest(String owner, Article article);

  /** 当前文章的标题与纯文本节选，长度按 UTF-16 单元计算。 */
  record Article(String title, String text) {
    public Article {
      PublishingRules.text(title, 200, true);
      PublishingRules.text(text, 16_000, false);
    }
  }

  /** 与发布草稿共享长度和网址规则的建议，标签仅包含展示名称。 */
  record Suggestion(String title, String summary, String slug, List<String> tags) {
    public Suggestion {
      title = PublishingRules.text(title, 200, false).strip();
      summary = PublishingRules.text(summary, 1000, false).strip();
      PublishingRules.slug(slug);
      if (tags == null || tags.size() > 5) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      tags = tags.stream().map(tag -> PublishingRules.text(tag, 50, false).strip()).toList();
      if (new HashSet<>(tags).size() != tags.size()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
  }
}
