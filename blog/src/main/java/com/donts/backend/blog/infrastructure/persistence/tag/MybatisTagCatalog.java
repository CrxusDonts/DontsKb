package com.donts.backend.blog.infrastructure.persistence.tag;

import com.donts.backend.blog.domain.repository.PublishingRepository.Page;
import com.donts.backend.blog.domain.tag.model.ManagementTag;
import com.donts.backend.blog.domain.tag.repository.TagCatalog;
import com.donts.backend.blog.infrastructure.persistence.tag.TagCatalogMapper.Row;
import com.donts.backend.common.json.JsonUtils;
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
    List<Row> rows = mapper.list(owner, query, pageSize, (long) (page - 1) * pageSize);
    List<ManagementTag> result =
        rows.stream()
            .map(
                row -> {
                  String[] names = JsonUtils.fromJson(row.names(), String[].class);
                  return new ManagementTag(
                      row.name(), row.slug(), Arrays.asList(names), row.count());
                })
            .toList();
    return new Page<>(result, total, page, pageSize);
  }
}
