package com.donts.backend.agent.infrastructure.persistence.memory;

import com.donts.backend.agent.application.memory.dto.PendingPreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/** 后台比较投影：生效记忆按最近更新时间倒序取最多 500 条，待印证观察优先展示提炼后的规则断言并兼容旧行原句切片。 */
@Mapper
public interface PreferenceReviewMapper {
  @Select(
      """
      SELECT id,revision,preference_topic AS topic,scope,content FROM agent_memories
      WHERE owner_id=#{owner} AND status='active' AND revoked_at IS NULL ORDER BY updated_at DESC,id LIMIT 500
      """)
  List<PreferenceCandidate> active(String owner);

  @Select(
      """
      SELECT o.preference_key AS key,o.preference_topic AS topic,o.scope,
             coalesce(nullif(o.content,''), substring(m.content from o.quote_start for o.quote_length)) AS quote
      FROM agent_memories o
      LEFT JOIN agent_conversation_messages m ON m.id=o.source_message_id AND m.owner_id=o.owner_id
      WHERE o.owner_id=#{owner} AND o.status='pending'
        AND coalesce(o.evidence_at,o.created_at)>=clock_timestamp()-interval '90 days'
        AND coalesce(nullif(o.content,''), substring(m.content from o.quote_start for o.quote_length)) IS NOT NULL
      ORDER BY coalesce(o.evidence_at,o.created_at) DESC,o.preference_key LIMIT 500
      """)
  List<PendingPreferenceCandidate> pending(String owner);

  @Select(
      """
      SELECT m.owner_id FROM agent_memories m
      LEFT JOIN agent_account_settings s ON s.owner_id=m.owner_id AND s.setting_type='memory'
      WHERE m.status='active' AND m.revoked_at IS NULL AND coalesce((s.value->>'enabled')::boolean,true)
      GROUP BY m.owner_id,m.scope,md5(btrim(m.content)),btrim(m.content)
      HAVING count(*)>1 AND min(m.revision)=1
      ORDER BY m.owner_id LIMIT 1
      """)
  String ownerWithDuplicates();
}
