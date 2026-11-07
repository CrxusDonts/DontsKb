package com.donts.backend.knowledge.infrastructure.persistence.reference;

import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface DocumentReferenceMapper {
  @Select(
      """
      <script>
      SELECT id, title, revision, (trashed_at IS NOT NULL) AS trashed
      FROM knowledge_documents WHERE owner_id = #{ownerId} AND id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
      ORDER BY id
      </script>
      """)
  List<DocumentReference> listOwned(
      @Param("ownerId") String ownerId, @Param("ids") List<String> ids);

  @Select(
      """
      <script>
      SELECT id, title, revision, false AS trashed
      FROM knowledge_documents WHERE owner_id = #{ownerId} AND trashed_at IS NULL AND id IN
      <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
      ORDER BY id FOR SHARE
      </script>
      """)
  List<DocumentReference> lockActive(
      @Param("ownerId") String ownerId, @Param("ids") List<String> ids);
}
