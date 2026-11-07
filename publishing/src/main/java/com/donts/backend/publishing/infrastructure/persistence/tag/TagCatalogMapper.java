package com.donts.backend.publishing.infrastructure.persistence.tag;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface TagCatalogMapper {
  /**
   * 聚合全部归属文章草稿后再按名字或slug过滤，分页不会影响total和names集合。
   */
  String CATALOG =
      """
      WITH grouped AS (
      SELECT min(t->>'name') AS name,t->>'slug' AS slug,
      jsonb_agg(DISTINCT t->>'name' ORDER BY t->>'name') AS names,count(*) AS count
      FROM publishing_posts p CROSS JOIN LATERAL jsonb_array_elements(p.metadata->'tags') t
      WHERE p.owner_id=#{owner} GROUP BY t->>'slug'),
      filtered AS (SELECT * FROM grouped WHERE #{query}='' OR position(lower(#{query}) IN lower(slug))>0
      OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(names) n WHERE position(lower(#{query}) IN lower(n))>0))
      """;

  @Select(CATALOG + "SELECT count(*) FROM filtered")
  long count(@Param("owner") String owner, @Param("query") String query);

  @Select(
      CATALOG
          + "SELECT name,slug,names::text,count FROM filtered ORDER BY slug LIMIT #{limit} OFFSET"
          + " #{offset}")
  List<Row> list(
      @Param("owner") String owner,
      @Param("query") String query,
      @Param("limit") int limit,
      @Param("offset") long offset);

  /**
   * @param name 稳定代表名
   * @param slug 聚合路径
   * @param names JSON字符串数组
   * @param count 文章数
   */
  record Row(String name, String slug, String names, long count) {}
}
