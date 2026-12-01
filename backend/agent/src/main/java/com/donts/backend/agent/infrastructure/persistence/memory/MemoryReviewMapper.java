package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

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
      SELECT owner_id,conversation_id,task_id,message_id,created_at,content
      FROM agent_memory_review_sources WHERE message_id=#{messageId} AND owner_id=#{ownerId}
      """)
  MemoryReviewSource source(MemoryReviewClaim claim);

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
      DELETE FROM agent_preference_observations WHERE (owner_id,preference_key) IN (
        SELECT owner_id,preference_key FROM agent_preference_observations
        WHERE observed_at<statement_timestamp()-interval '90 days' LIMIT 128 FOR UPDATE SKIP LOCKED)
      """)
  void pruneObservations();

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      "SELECT after_owner,cutoff FROM agent_memory_review_backfill WHERE NOT completed FOR UPDATE"
          + " SKIP LOCKED")
  MemoryReviewBackfill backfill();

  @Select(
      """
      SELECT DISTINCT owner_id FROM agent_conversations
      WHERE owner_id>#{afterOwner} AND created_at<=#{cutoff}
        AND updated_at>=CAST(#{cutoff} AS timestamptz)-interval '90 days'
      ORDER BY owner_id LIMIT 8
      """)
  List<String> nextOwners(MemoryReviewBackfill cursor);

  @Insert(
      """
      WITH recent AS MATERIALIZED (
        SELECT m.id FROM (
          SELECT id FROM agent_conversations WHERE owner_id=#{owner}
            AND updated_at>=CAST(#{cutoff} AS timestamptz)-interval '90 days' AND created_at<=#{cutoff}
          ORDER BY updated_at DESC,id LIMIT 16
        ) c CROSS JOIN LATERAL (
          SELECT id FROM agent_conversation_messages WHERE owner_id=#{owner} AND conversation_id=c.id
            AND created_at<=#{cutoff} AND created_at>=CAST(#{cutoff} AS timestamptz)-interval '90 days'
          ORDER BY created_at DESC,id DESC LIMIT 32
        ) m
      )
      INSERT INTO agent_memory_reviews(message_id,owner_id,source_created_at)
      SELECT s.message_id,s.owner_id,s.created_at FROM recent r JOIN agent_memory_review_sources s ON s.message_id=r.id
      ORDER BY s.created_at DESC,s.message_id DESC LIMIT 32
      ON CONFLICT(message_id) DO NOTHING
      """)
  void backfillOwner(String owner, Instant cutoff);

  @Update(
      "UPDATE agent_memory_review_backfill SET after_owner=#{cursor},completed=#{done} WHERE"
          + " singleton")
  void advanceBackfill(String cursor, boolean done);
}
