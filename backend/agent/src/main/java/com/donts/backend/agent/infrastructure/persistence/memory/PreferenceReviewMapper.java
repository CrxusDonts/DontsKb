package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/** 后台比较投影。候选原话在读取时从用户消息中截取，永久表不复制原始对话。 */
@Mapper
public interface PreferenceReviewMapper {
  @Select(
      """
      SELECT id,revision,preference_topic AS topic,scope,content FROM agent_memories
      WHERE owner_id=#{owner} AND revoked_at IS NULL ORDER BY id
      """)
  List<PreferenceCandidate> active(String owner);

  @Select(
      """
      SELECT o.preference_key AS key,o.preference_topic AS topic,o.scope,
             substring(m.content from o.quote_start for o.quote_length) AS quote
      FROM agent_preference_observations o
      JOIN agent_conversation_messages m ON m.id=o.source_message_id AND m.owner_id=o.owner_id
      WHERE o.owner_id=#{owner} AND o.observed_at>=clock_timestamp()-interval '90 days'
      ORDER BY o.preference_key
      """)
  List<PendingPreferenceCandidate> pending(String owner);

  @Select(
      """
      SELECT m.owner_id FROM agent_memories m
      LEFT JOIN agent_memory_settings s ON s.owner_id=m.owner_id
      WHERE m.revoked_at IS NULL AND coalesce(s.enabled,true)
      GROUP BY m.owner_id,m.scope,md5(btrim(m.content)),btrim(m.content)
      HAVING count(*)>1 AND min(m.revision)=1
      ORDER BY m.owner_id LIMIT 1
      """)
  String ownerWithDuplicates();
}
