package com.donts.backend.agent.infrastructure.persistence.embedding;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** 对本次允许的少量候选按输入顺序做精确余弦计算；不写库、不读取记忆或其他账号的向量。 */
@Mapper
public interface ToolSimilarityMapper {
  @Select(
      """
      SELECT 1 - (CAST(candidate AS vector) <=> CAST(#{query} AS vector))
      FROM jsonb_array_elements_text(CAST(#{documents} AS jsonb)) WITH ORDINALITY AS input(candidate, ordinal)
      ORDER BY ordinal
      """)
  List<Double> cosine(@Param("query") String query, @Param("documents") String documents);
}
