package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 后台个人记忆回顾队列表、来源投影与前台写冲突检测的 MyBatis Mapper。 */
@Mapper
public interface MemoryReviewMapper {
  @Insert(
      """
      INSERT INTO agent_memory_reviews(message_id,owner_id,source_created_at)
      SELECT message_id,owner_id,created_at FROM agent_memory_review_sources
      WHERE owner_id=#{owner} AND message_id=#{message}
      ON CONFLICT(message_id) DO NOTHING
      """)
  void enqueue(String owner, String message);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      value =
          """
          WITH picked AS (
            SELECT q.message_id FROM agent_memory_reviews q
            WHERE q.finished_at IS NULL AND q.attempts<3
              AND q.available_at<=statement_timestamp()
              AND q.claim_token IS NULL
              AND NOT EXISTS (SELECT 1 FROM agent_memory_reviews_waiting_for_model wait WHERE wait.message_id=q.message_id)
              AND NOT EXISTS (SELECT 1 FROM agent_memory_reviews prior
                  WHERE prior.owner_id=q.owner_id AND prior.finished_at IS NULL
                    AND (prior.source_created_at,prior.message_id)<(q.source_created_at,q.message_id)
                    AND NOT EXISTS (SELECT 1 FROM agent_memory_reviews_waiting_for_model wait
                        WHERE wait.message_id=prior.message_id))
              AND NOT EXISTS (SELECT 1 FROM agent_memory_reviews active
                  WHERE active.owner_id=q.owner_id AND active.claim_token IS NOT NULL)
              AND (q.source_created_at<=statement_timestamp()-4*#{quietMillis}*interval '1 millisecond'
                OR NOT EXISTS (SELECT 1 FROM agent_memory_reviews recent
                    WHERE recent.owner_id=q.owner_id AND recent.finished_at IS NULL
                      AND recent.source_created_at>statement_timestamp()-#{quietMillis}*interval '1 millisecond'))
            ORDER BY q.available_at,q.message_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED
          )
          UPDATE agent_memory_reviews q SET claim_token=gen_random_uuid(), attempts=q.attempts+1,
            lease_until=clock_timestamp()+interval '90 seconds'
          FROM picked WHERE picked.message_id=q.message_id
          RETURNING q.owner_id,q.message_id,q.claim_token::text AS claim_token
          """,
      affectData = true)
  MemoryReviewClaim claim(long quietMillis);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      """
      SELECT EXISTS(SELECT 1 FROM agent_memory_reviews
        WHERE message_id=#{messageId} AND owner_id=#{ownerId} AND claim_token=CAST(#{claimToken} AS uuid)
          AND lease_until>clock_timestamp() FOR UPDATE)
      """)
  boolean lockClaim(MemoryReviewClaim claim);

  @Select(
      """
      SELECT s.owner_id,s.conversation_id,s.task_id,s.message_id,s.created_at,s.content,
             left(t.answer,600) AS assistant_context
      FROM agent_memory_review_sources s
      LEFT JOIN agent_tasks t ON t.id=s.task_id AND t.owner_id=s.owner_id
      WHERE s.message_id=#{messageId} AND s.owner_id=#{ownerId}
      """)
  MemoryReviewSourceRow sourceRow(MemoryReviewClaim claim);

  /** 按领取凭证读取后台回顾来源并附带来源任务答复的有界只读上下文。 */
  default MemoryReviewSource source(MemoryReviewClaim claim) {
    MemoryReviewSourceRow row = sourceRow(claim);
    return row == null ? null : row.toSource();
  }

  /** 检查来源任务是否已由前台 {@code memory} 工具修改过个人记忆或写入过 {@code memory_updated} 事件。 */
  @Select(
      """
      SELECT EXISTS (
        SELECT 1 FROM agent_memories
        WHERE owner_id=#{ownerId} AND source_task_id=#{taskId}
      ) OR EXISTS (
        SELECT 1 FROM agent_events e
        JOIN agent_conversations c ON c.id=e.conversation_id
        WHERE c.owner_id=#{ownerId} AND e.task_id=#{taskId} AND e.kind='memory_updated'
      )
      """)
  boolean taskAlreadyMutatedMemory(
      @Param("ownerId") String ownerId, @Param("taskId") String taskId);

  @Update(
      """
      UPDATE agent_memory_reviews SET finished_at=clock_timestamp(), claim_token=NULL,lease_until=NULL,last_failure=NULL
      WHERE message_id=#{messageId} AND owner_id=#{ownerId} AND claim_token=CAST(#{claimToken} AS uuid)
        AND lease_until>clock_timestamp()
      """)
  int finish(MemoryReviewClaim claim);

  @Update(
      """
      UPDATE agent_memory_reviews SET claim_token=NULL,lease_until=NULL,
        last_failure=#{reason},available_at=clock_timestamp()+attempts*attempts*interval '1 minute',
        finished_at=CASE WHEN attempts=3 THEN clock_timestamp() END
      WHERE message_id=#{claim.messageId} AND owner_id=#{claim.ownerId} AND claim_token=CAST(#{claim.claimToken} AS uuid)
        AND lease_until>clock_timestamp()
      """)
  void defer(MemoryReviewClaim claim, String reason);

  @Update(
      """
      UPDATE agent_memory_reviews SET finished_at=CASE WHEN attempts=3 THEN clock_timestamp() END,
        claim_token=NULL,lease_until=NULL,last_failure='lease_expired'
      WHERE message_id IN (SELECT message_id FROM agent_memory_reviews
        WHERE claim_token IS NOT NULL AND lease_until<=statement_timestamp() LIMIT 128 FOR UPDATE SKIP LOCKED)
      """)
  void recoverExpired();

  @Delete(
      """
      DELETE FROM agent_memory_reviews WHERE message_id IN (
        SELECT message_id FROM agent_memory_reviews WHERE source_created_at<statement_timestamp()-interval '90 days'
        LIMIT 128 FOR UPDATE SKIP LOCKED)
      """)
  void pruneReviews();

  @Delete(
      """
      DELETE FROM agent_memories WHERE id IN (
        SELECT id FROM agent_memories
        WHERE status='pending' AND coalesce(evidence_at,created_at)<statement_timestamp()-interval '90 days'
        LIMIT 128 FOR UPDATE SKIP LOCKED)
      """)
  void pruneObservations();
}
