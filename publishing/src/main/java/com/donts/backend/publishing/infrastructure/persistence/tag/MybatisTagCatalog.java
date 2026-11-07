package com.donts.backend.publishing.infrastructure.persistence.tag;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.publishing.domain.repository.PublishingRepository.Page;
import com.donts.backend.publishing.domain.tag.model.ManagementTag;
import com.donts.backend.publishing.domain.tag.repository.TagCatalog;
import java.util.Arrays;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisTagCatalog implements TagCatalog {
  /**
   * 全目录聚合SQL；不从文章分页推导。
   */
  private final TagCatalogMapper mapper;

  @Override
  public Page<ManagementTag> list(String owner, String query, int page, int pageSize) {
    long total = mapper.count(owner, query);
    List<ManagementTag> result =
        mapper.list(owner, query, pageSize, (long) (page - 1) * pageSize).stream()
            .map(
                row ->
                    new ManagementTag(
                        row.name(),
                        row.slug(),
                        Arrays.asList(JsonUtils.fromJson(row.names(), String[].class)),
                        row.count()))
            .toList();
    return new Page<>(result, total, page, pageSize);
  }
}
