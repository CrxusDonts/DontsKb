package com.donts.backend.knowledge.infrastructure.persistence.navigation;

import com.donts.backend.knowledge.domain.tree.model.NavigationEntry;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import java.util.List;
import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface NavigationMapper {
  @Select("SELECT id FROM identity_accounts WHERE id = #{ownerId} FOR NO KEY UPDATE")
  String lockOwner(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT d.id, d.title, n.parent_id, n.position
      FROM knowledge_documents d
      LEFT JOIN knowledge_document_navigation n
        ON n.document_id = d.id AND n.owner_id = d.owner_id
      WHERE d.owner_id = #{ownerId} AND d.trashed_at IS NULL
      ORDER BY d.created_at, d.id
      LIMIT #{limit}
      """)
  @ConstructorArgs({
    @Arg(column = "id", javaType = String.class),
    @Arg(column = "title", javaType = String.class),
    @Arg(column = "parent_id", javaType = String.class),
    @Arg(column = "position", javaType = Integer.class)
  })
  List<NavigationEntry> listOwned(@Param("ownerId") String ownerId, @Param("limit") int limit);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_navigation (document_id, owner_id, parent_id, position)
      VALUES
      <foreach collection="nodes" item="node" separator=",">
        (#{node.id}, #{ownerId}, #{node.parentId,jdbcType=VARCHAR}, #{node.position})
      </foreach>
      ON CONFLICT (document_id, owner_id)
      DO UPDATE SET parent_id = EXCLUDED.parent_id, position = EXCLUDED.position
      </script>
      """)
  int saveOwned(@Param("ownerId") String ownerId, @Param("nodes") List<NavigationNode> nodes);
}
