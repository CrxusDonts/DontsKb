package com.donts.backend.agent.infrastructure.persistence.embedding;

import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 个人记忆与历史情景任务向量索引 MyBatis Mapper。 */
@Mapper
public interface MemoryEmbeddingMapper {
  @Select(
      """
      SELECT m.id,
             m.preference_topic AS topic,
             m.scope,
             m.content,
             m.updated_at AS source_updated_at,
             e.content_hash AS existing_content_hash,
             e.embedding_fingerprint AS existing_fingerprint
      FROM agent_memories m
      LEFT JOIN agent_memory_embeddings e
        ON e.memory_id = m.id AND e.owner_id = m.owner_id
      WHERE m.owner_id = #{ownerId}
        AND m.status = 'active'
        AND m.revoked_at IS NULL
        AND (
          e.memory_id IS NULL
          OR e.updated_at < m.updated_at
          OR CAST(#{activeFingerprint} AS varchar(64)) IS NULL
          OR e.embedding_fingerprint <> CAST(#{activeFingerprint} AS varchar(64))
        )
      ORDER BY m.updated_at DESC, m.id
      LIMIT #{limit}
      """)
  List<EmbeddingWorkItem.MemoryItem> findMemoriesNeedingEmbedding(
      @Param("ownerId") String ownerId,
      @Param("activeFingerprint") String activeFingerprint,
      @Param("limit") int limit);

  @Select(
      """
      WITH recent_tasks AS (
        SELECT t.id,
               t.conversation_id,
               t.owner_id,
               t.goal,
               t.goal_revision,
               t.answer,
               t.updated_at
        FROM agent_tasks t
        WHERE t.owner_id = #{ownerId}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
        ORDER BY t.updated_at DESC, t.id
        LIMIT #{maxRecentEpisodes}
      ), pending AS (
        SELECT t.id,
               t.conversation_id,
               t.owner_id,
               t.goal,
               t.goal_revision,
               t.answer,
               t.updated_at,
               e.content_hash AS existing_content_hash,
               e.embedding_fingerprint AS existing_fingerprint
        FROM recent_tasks t
        LEFT JOIN agent_episode_embeddings e
          ON e.task_id = t.id AND e.owner_id = t.owner_id
        WHERE e.task_id IS NULL
           OR e.task_updated_at < t.updated_at
           OR CAST(#{activeFingerprint} AS varchar(64)) IS NULL
           OR e.embedding_fingerprint <> CAST(#{activeFingerprint} AS varchar(64))
        ORDER BY t.updated_at DESC, t.id
        LIMIT #{limit}
      )
      SELECT p.id,
             p.conversation_id,
             c.title AS conversation_title,
             left(p.goal, 500) AS goal,
             deliveries.labels AS delivery_labels,
             left(p.answer, 1500) AS answer,
             p.updated_at AS source_updated_at,
             p.existing_content_hash,
             p.existing_fingerprint
      FROM pending p
      JOIN agent_conversations c
        ON c.id = p.conversation_id AND c.owner_id = p.owner_id
      LEFT JOIN LATERAL (
        SELECT string_agg(d.label, '；' ORDER BY d.ordinal) AS labels
        FROM (
          SELECT d.label, d.ordinal
          FROM agent_task_deliveries d
          WHERE d.owner_id = p.owner_id
            AND d.task_id = p.id
            AND d.goal_revision = p.goal_revision
          ORDER BY d.ordinal
          LIMIT 16
        ) d
      ) deliveries ON true
      ORDER BY p.updated_at DESC, p.id
      """)
  List<EmbeddingWorkItem.EpisodeItem> findEpisodesNeedingEmbedding(
      @Param("ownerId") String ownerId,
      @Param("activeFingerprint") String activeFingerprint,
      @Param("maxRecentEpisodes") int maxRecentEpisodes,
      @Param("limit") int limit);

  @Insert(
      """
      INSERT INTO agent_memory_embeddings(
        memory_id,
        owner_id,
        content_hash,
        embedding_fingerprint,
        embedding_dim,
        embedding,
        updated_at
      )
      SELECT m.id,
             m.owner_id,
             #{write.contentHash},
             #{write.embeddingFingerprint},
             #{write.embeddingDim},
             CAST(#{write.vectorLiteral} AS vector),
             GREATEST(clock_timestamp(), coalesce(CAST(#{write.sourceUpdatedAt} AS timestamptz), clock_timestamp()))
      FROM agent_memories m
      WHERE m.id = #{write.memoryId}
        AND m.owner_id = #{write.ownerId}
        AND m.status = 'active'
        AND m.revoked_at IS NULL
        AND (
          CAST(#{write.sourceUpdatedAt} AS timestamptz) IS NULL
          OR m.updated_at <= CAST(#{write.sourceUpdatedAt} AS timestamptz)
        )
      ON CONFLICT (memory_id) DO UPDATE
      SET content_hash = EXCLUDED.content_hash,
          embedding_fingerprint = EXCLUDED.embedding_fingerprint,
          embedding_dim = EXCLUDED.embedding_dim,
          embedding = EXCLUDED.embedding,
          updated_at = EXCLUDED.updated_at
      """)
  int upsertMemoryEmbedding(@Param("write") EmbeddingUpsert.MemoryWrite write);

  @Insert(
      """
      INSERT INTO agent_episode_embeddings(
        task_id,
        owner_id,
        conversation_id,
        content_hash,
        embedding_fingerprint,
        embedding_dim,
        embedding,
        task_updated_at,
        updated_at
      )
      SELECT t.id,
             t.owner_id,
             t.conversation_id,
             #{write.contentHash},
             #{write.embeddingFingerprint},
             #{write.embeddingDim},
             CAST(#{write.vectorLiteral} AS vector),
             #{write.taskUpdatedAt},
             clock_timestamp()
      FROM agent_tasks t
      WHERE t.id = #{write.taskId}
        AND t.owner_id = #{write.ownerId}
        AND t.superseded_by_task_id IS NULL
        AND t.status IN ('completed', 'blocked', 'cancelled')
        AND t.updated_at <= CAST(#{write.taskUpdatedAt} AS timestamptz)
      ON CONFLICT (task_id) DO UPDATE
      SET conversation_id = EXCLUDED.conversation_id,
          content_hash = EXCLUDED.content_hash,
          embedding_fingerprint = EXCLUDED.embedding_fingerprint,
          embedding_dim = EXCLUDED.embedding_dim,
          embedding = EXCLUDED.embedding,
          task_updated_at = EXCLUDED.task_updated_at,
          updated_at = EXCLUDED.updated_at
      """)
  int upsertEpisodeEmbedding(@Param("write") EmbeddingUpsert.EpisodeWrite write);

  @Update(
      """
      UPDATE agent_memory_embeddings
      SET updated_at = GREATEST(clock_timestamp(), coalesce(CAST(#{sourceUpdatedAt} AS timestamptz), clock_timestamp()))
      WHERE memory_id = #{memoryId}
        AND owner_id = #{ownerId}
        AND content_hash = #{contentHash}
        AND embedding_fingerprint = #{embeddingFingerprint}
      """)
  int touchMemoryEmbeddingUpdatedAt(
      @Param("ownerId") String ownerId,
      @Param("memoryId") String memoryId,
      @Param("contentHash") String contentHash,
      @Param("embeddingFingerprint") String embeddingFingerprint,
      @Param("sourceUpdatedAt") Instant sourceUpdatedAt);

  @Update(
      """
      UPDATE agent_episode_embeddings
      SET task_updated_at = #{taskUpdatedAt},
          updated_at = clock_timestamp()
      WHERE task_id = #{taskId}
        AND owner_id = #{ownerId}
        AND content_hash = #{contentHash}
        AND embedding_fingerprint = #{embeddingFingerprint}
      """)
  int touchEpisodeEmbeddingUpdatedAt(
      @Param("ownerId") String ownerId,
      @Param("taskId") String taskId,
      @Param("contentHash") String contentHash,
      @Param("embeddingFingerprint") String embeddingFingerprint,
      @Param("taskUpdatedAt") Instant taskUpdatedAt);

  @Delete(
      """
      DELETE FROM agent_episode_embeddings
      WHERE owner_id = #{ownerId}
        AND task_id = #{taskId}
      """)
  int deleteEpisodeEmbedding(@Param("ownerId") String ownerId, @Param("taskId") String taskId);

  @Delete(
      """
      DELETE FROM agent_memory_embeddings e
      USING agent_memories m
      WHERE e.memory_id = m.id
        AND e.owner_id = m.owner_id
        AND (m.status <> 'active' OR m.revoked_at IS NOT NULL)
      """)
  int deleteRevokedMemoryEmbeddings();

  @Select(
      """
      SELECT count(*)
      FROM agent_memories
      WHERE owner_id = #{ownerId}
        AND status = 'active'
        AND revoked_at IS NULL
      """)
  int countTotalMemories(@Param("ownerId") String ownerId);

  @Select(
      """
      SELECT count(*)
      FROM agent_memory_embeddings e
      JOIN agent_memories m
        ON m.id = e.memory_id AND m.owner_id = e.owner_id
      WHERE e.owner_id = #{ownerId}
        AND m.status = 'active'
        AND m.revoked_at IS NULL
        AND e.embedding_fingerprint = #{fingerprint}
      """)
  int countIndexedMemories(
      @Param("ownerId") String ownerId, @Param("fingerprint") String fingerprint);

  @Select(
      """
      SELECT CAST(LEAST(count(*), #{maxRecentEpisodes}) AS integer)
      FROM agent_tasks
      WHERE owner_id = #{ownerId}
        AND superseded_by_task_id IS NULL
        AND status IN ('completed', 'blocked', 'cancelled')
      """)
  int countTotalEpisodes(
      @Param("ownerId") String ownerId, @Param("maxRecentEpisodes") int maxRecentEpisodes);

  @Select(
      """
      WITH recent_tasks AS (
        SELECT t.id, t.owner_id
        FROM agent_tasks t
        WHERE t.owner_id = #{ownerId}
          AND t.superseded_by_task_id IS NULL
          AND t.status IN ('completed', 'blocked', 'cancelled')
        ORDER BY t.updated_at DESC, t.id
        LIMIT #{maxRecentEpisodes}
      )
      SELECT count(*)
      FROM recent_tasks t
      JOIN agent_episode_embeddings e
        ON e.task_id = t.id AND e.owner_id = t.owner_id
      WHERE e.embedding_fingerprint = #{fingerprint}
      """)
  int countIndexedEpisodes(
      @Param("ownerId") String ownerId,
      @Param("fingerprint") String fingerprint,
      @Param("maxRecentEpisodes") int maxRecentEpisodes);

  @Select(
      """
      SELECT embedding_dim
      FROM (
        SELECT embedding_dim, updated_at
        FROM agent_memory_embeddings
        WHERE owner_id = #{ownerId}
          AND (
            CAST(#{fingerprintPrefixHint} AS varchar(64)) IS NULL
            OR embedding_fingerprint LIKE CAST(#{fingerprintPrefixHint} AS varchar(64)) || '%'
          )
        UNION ALL
        SELECT embedding_dim, updated_at
        FROM agent_episode_embeddings
        WHERE owner_id = #{ownerId}
          AND (
            CAST(#{fingerprintPrefixHint} AS varchar(64)) IS NULL
            OR embedding_fingerprint LIKE CAST(#{fingerprintPrefixHint} AS varchar(64)) || '%'
          )
      ) latest
      ORDER BY updated_at DESC
      LIMIT 1
      """)
  Integer findLatestActiveDimension(
      @Param("ownerId") String ownerId,
      @Param("fingerprintPrefixHint") String fingerprintPrefixHint);
}
