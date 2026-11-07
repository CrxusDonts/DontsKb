package com.donts.backend.knowledge.infrastructure.persistence.reference;

import com.donts.backend.knowledge.domain.reference.model.Backlink;
import com.donts.backend.knowledge.domain.reference.model.ContentBlock;
import com.donts.backend.knowledge.domain.reference.model.DocumentLink;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface ContentProjectionMapper {
  @Delete(
      "DELETE FROM knowledge_document_links WHERE owner_id = #{ownerId} AND source_document_id = #{documentId}")
  void deleteLinks(@Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_links(owner_id, source_document_id, source_block_id,
        target_document_id, target_block_id, source_excerpt, position) VALUES
      <foreach collection="links" item="link" index="position" separator=",">
        (#{ownerId}, #{documentId}, #{link.sourceBlockId}, #{link.targetDocumentId},
          #{link.targetBlockId}, #{link.sourceExcerpt}, #{position})
      </foreach>
      </script>
      """)
  void insertLinks(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("links") List<DocumentLink> links);

  @Delete(
      "DELETE FROM knowledge_document_blocks WHERE owner_id = #{ownerId} AND document_id = #{documentId}")
  void deleteBlocks(@Param("ownerId") String ownerId, @Param("documentId") String documentId);

  @Insert(
      """
      <script>
      INSERT INTO knowledge_document_blocks(owner_id, document_id, block_id, text, position) VALUES
      <foreach collection="blocks" item="block" index="position" separator=",">
        (#{ownerId}, #{documentId}, #{block.blockId}, #{block.text}, #{position})
      </foreach>
      </script>
      """)
  void insertBlocks(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("blocks") List<ContentBlock> blocks);

  @Select(
      """
      SELECT l.source_document_id, s.title AS source_title, l.source_excerpt, l.source_block_id, l.target_block_id
      FROM knowledge_document_links l
      JOIN knowledge_documents s ON s.id = l.source_document_id AND s.owner_id = l.owner_id AND s.trashed_at IS NULL
      JOIN knowledge_documents t ON t.id = l.target_document_id AND t.owner_id = l.owner_id AND t.trashed_at IS NULL
      WHERE l.owner_id = #{ownerId} AND l.target_document_id = #{documentId}
      ORDER BY s.updated_at DESC, l.source_document_id, l.position LIMIT #{limit}
      """)
  List<Backlink> backlinks(
      @Param("ownerId") String ownerId,
      @Param("documentId") String documentId,
      @Param("limit") int limit);
}
