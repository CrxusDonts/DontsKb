package com.donts.backend.agent.infrastructure.persistence.memory;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 基于 {@code pgvector} 部分 {@code halfvec} HNSW 与通用 {@code vector} 的稠密向量检索 Mapper。 */
@Mapper
public interface HybridMemorySearchMapper {
  /** 在当前只读或读写事务内启用 HNSW 宽松顺序迭代扫描，防止多租户过滤导致候选不足。 */
  @Update("SET LOCAL hnsw.iterative_scan = 'relaxed_order'")
  void enableRelaxedHnswScan();

  /** 按实际向量维度路由到对应的部分 {@code halfvec} HNSW 索引或通用 {@code vector} 扫描（历史情景任务）。 */
  default List<RankedCandidate> searchDenseEpisodes(
      String ownerId,
      String excludeConversationId,
      String fingerprint,
      int dim,
      String vectorLiteral,
      Integer recentDays,
      double maxDistance,
      int limit) {
    return switch (dim) {
      case 768 ->
          searchDenseEpisodes768(
              ownerId,
              excludeConversationId,
              fingerprint,
              vectorLiteral,
              recentDays,
              maxDistance,
              limit);
      case 1024 ->
          searchDenseEpisodes1024(
              ownerId,
              excludeConversationId,
              fingerprint,
              vectorLiteral,
              recentDays,
              maxDistance,
              limit);
      case 1536 ->
          searchDenseEpisodes1536(
              ownerId,
              excludeConversationId,
              fingerprint,
              vectorLiteral,
              recentDays,
              maxDistance,
              limit);
      case 3072 ->
          searchDenseEpisodes3072(
              ownerId,
              excludeConversationId,
              fingerprint,
              vectorLiteral,
              recentDays,
              maxDistance,
              limit);
      default ->
          searchDenseEpisodesGeneric(
              ownerId,
              excludeConversationId,
              fingerprint,
              dim,
              vectorLiteral,
              recentDays,
              maxDistance,
              limit);
    };
  }

  /** 按实际向量维度路由到对应的部分 {@code halfvec} HNSW 索引或通用 {@code vector} 扫描（个人长期记忆）。 */
  default List<RankedCandidate> searchDenseMemories(
      String ownerId,
      String fingerprint,
      int dim,
      String vectorLiteral,
      double maxDistance,
      int limit) {
    return switch (dim) {
      case 768 -> searchDenseMemories768(ownerId, fingerprint, vectorLiteral, maxDistance, limit);
      case 1024 -> searchDenseMemories1024(ownerId, fingerprint, vectorLiteral, maxDistance, limit);
      case 1536 -> searchDenseMemories1536(ownerId, fingerprint, vectorLiteral, maxDistance, limit);
      case 3072 -> searchDenseMemories3072(ownerId, fingerprint, vectorLiteral, maxDistance, limit);
      default ->
          searchDenseMemoriesGeneric(ownerId, fingerprint, dim, vectorLiteral, maxDistance, limit);
    };
  }

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.task_id AS id,
               e.task_updated_at AS updated_at,
               (e.embedding::halfvec(768)) <=> CAST(#{vectorLiteral} AS halfvec(768)) AS distance
        FROM agent_episode_embeddings e
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 768
          AND e.conversation_id <> #{excludeConversationId}
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR e.task_updated_at >= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
        ORDER BY (e.embedding::halfvec(768)) <=> CAST(#{vectorLiteral} AS halfvec(768)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseEpisodes768(
      @Param("ownerId") String ownerId,
      @Param("excludeConversationId") String excludeConversationId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("recentDays") Integer recentDays,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.task_id AS id,
               e.task_updated_at AS updated_at,
               (e.embedding::halfvec(1024)) <=> CAST(#{vectorLiteral} AS halfvec(1024)) AS distance
        FROM agent_episode_embeddings e
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 1024
          AND e.conversation_id <> #{excludeConversationId}
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR e.task_updated_at >= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
        ORDER BY (e.embedding::halfvec(1024)) <=> CAST(#{vectorLiteral} AS halfvec(1024)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseEpisodes1024(
      @Param("ownerId") String ownerId,
      @Param("excludeConversationId") String excludeConversationId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("recentDays") Integer recentDays,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.task_id AS id,
               e.task_updated_at AS updated_at,
               (e.embedding::halfvec(1536)) <=> CAST(#{vectorLiteral} AS halfvec(1536)) AS distance
        FROM agent_episode_embeddings e
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 1536
          AND e.conversation_id <> #{excludeConversationId}
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR e.task_updated_at >= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
        ORDER BY (e.embedding::halfvec(1536)) <=> CAST(#{vectorLiteral} AS halfvec(1536)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseEpisodes1536(
      @Param("ownerId") String ownerId,
      @Param("excludeConversationId") String excludeConversationId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("recentDays") Integer recentDays,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.task_id AS id,
               e.task_updated_at AS updated_at,
               (e.embedding::halfvec(3072)) <=> CAST(#{vectorLiteral} AS halfvec(3072)) AS distance
        FROM agent_episode_embeddings e
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 3072
          AND e.conversation_id <> #{excludeConversationId}
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR e.task_updated_at >= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
        ORDER BY (e.embedding::halfvec(3072)) <=> CAST(#{vectorLiteral} AS halfvec(3072)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseEpisodes3072(
      @Param("ownerId") String ownerId,
      @Param("excludeConversationId") String excludeConversationId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("recentDays") Integer recentDays,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.task_id AS id,
               e.task_updated_at AS updated_at,
               e.embedding <=> CAST(#{vectorLiteral} AS vector) AS distance
        FROM agent_episode_embeddings e
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = #{dim}
          AND e.conversation_id <> #{excludeConversationId}
          AND (CAST(#{recentDays} AS integer) IS NULL
               OR e.task_updated_at >= clock_timestamp() - make_interval(days => CAST(#{recentDays} AS integer)))
        ORDER BY e.embedding <=> CAST(#{vectorLiteral} AS vector) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseEpisodesGeneric(
      @Param("ownerId") String ownerId,
      @Param("excludeConversationId") String excludeConversationId,
      @Param("fingerprint") String fingerprint,
      @Param("dim") int dim,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("recentDays") Integer recentDays,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.memory_id AS id,
               m.updated_at,
               (e.embedding::halfvec(768)) <=> CAST(#{vectorLiteral} AS halfvec(768)) AS distance
        FROM agent_memory_embeddings e
        JOIN agent_memories m
          ON m.id = e.memory_id AND m.owner_id = e.owner_id AND m.status = 'active' AND m.revoked_at IS NULL
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 768
        ORDER BY (e.embedding::halfvec(768)) <=> CAST(#{vectorLiteral} AS halfvec(768)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseMemories768(
      @Param("ownerId") String ownerId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.memory_id AS id,
               m.updated_at,
               (e.embedding::halfvec(1024)) <=> CAST(#{vectorLiteral} AS halfvec(1024)) AS distance
        FROM agent_memory_embeddings e
        JOIN agent_memories m
          ON m.id = e.memory_id AND m.owner_id = e.owner_id AND m.status = 'active' AND m.revoked_at IS NULL
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 1024
        ORDER BY (e.embedding::halfvec(1024)) <=> CAST(#{vectorLiteral} AS halfvec(1024)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseMemories1024(
      @Param("ownerId") String ownerId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.memory_id AS id,
               m.updated_at,
               (e.embedding::halfvec(1536)) <=> CAST(#{vectorLiteral} AS halfvec(1536)) AS distance
        FROM agent_memory_embeddings e
        JOIN agent_memories m
          ON m.id = e.memory_id AND m.owner_id = e.owner_id AND m.status = 'active' AND m.revoked_at IS NULL
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 1536
        ORDER BY (e.embedding::halfvec(1536)) <=> CAST(#{vectorLiteral} AS halfvec(1536)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseMemories1536(
      @Param("ownerId") String ownerId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.memory_id AS id,
               m.updated_at,
               (e.embedding::halfvec(3072)) <=> CAST(#{vectorLiteral} AS halfvec(3072)) AS distance
        FROM agent_memory_embeddings e
        JOIN agent_memories m
          ON m.id = e.memory_id AND m.owner_id = e.owner_id AND m.status = 'active' AND m.revoked_at IS NULL
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = 3072
        ORDER BY (e.embedding::halfvec(3072)) <=> CAST(#{vectorLiteral} AS halfvec(3072)) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseMemories3072(
      @Param("ownerId") String ownerId,
      @Param("fingerprint") String fingerprint,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);

  @Select(
      """
      SELECT id, updated_at
      FROM (
        SELECT e.memory_id AS id,
               m.updated_at,
               e.embedding <=> CAST(#{vectorLiteral} AS vector) AS distance
        FROM agent_memory_embeddings e
        JOIN agent_memories m
          ON m.id = e.memory_id AND m.owner_id = e.owner_id AND m.status = 'active' AND m.revoked_at IS NULL
        WHERE e.owner_id = #{ownerId}
          AND e.embedding_fingerprint = #{fingerprint}
          AND e.embedding_dim = #{dim}
        ORDER BY e.embedding <=> CAST(#{vectorLiteral} AS vector) ASC
        LIMIT #{limit}
      ) ranked
      WHERE ranked.distance <= #{maxDistance}
      ORDER BY ranked.distance ASC, ranked.updated_at DESC, ranked.id
      """)
  List<RankedCandidate> searchDenseMemoriesGeneric(
      @Param("ownerId") String ownerId,
      @Param("fingerprint") String fingerprint,
      @Param("dim") int dim,
      @Param("vectorLiteral") String vectorLiteral,
      @Param("maxDistance") double maxDistance,
      @Param("limit") int limit);
}
