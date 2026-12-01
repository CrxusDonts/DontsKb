package com.donts.backend.agent.infrastructure.persistence.task;

import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface CapabilityMapper {
  @Insert(
      "INSERT INTO agent_task_capabilities(task_id,owner_id,snapshot) VALUES(#{taskId},#{ownerId},CAST(#{snapshot} AS jsonb)) ON CONFLICT(task_id) DO NOTHING")
  int insert(String ownerId, String taskId, String snapshot);

  @Select(
      "SELECT snapshot::text FROM agent_task_capabilities WHERE owner_id=#{ownerId} AND task_id=#{taskId}")
  String find(String ownerId, String taskId);

  @Select(
      """
      SELECT s.connection_id,c.name AS connection_name,s.tool_name,s.catalog_hash,s.grant_id,
             g.resource AS resource_scope
      FROM agent_task_mcp_business_access s
      JOIN agent_tasks t ON t.id=s.task_id AND t.owner_id=s.owner_id AND t.goal_revision=s.goal_revision
      JOIN agent_mcp_business_grants g ON g.id=s.grant_id AND g.owner_id=s.owner_id
      JOIN agent_mcp_connections c ON c.id=s.connection_id AND c.owner_id=s.owner_id
      WHERE s.task_id=#{taskId} AND s.owner_id=#{ownerId} AND t.session_digest=#{session}
        AND g.revoked_at IS NULL AND c.revoked_at IS NULL AND s.catalog_hash=g.catalog_hash
        AND c.tested_at IS NOT NULL AND c.error_code IS NULL
      """)
  List<AdmissionMcpScope> frozenScopes(String ownerId, String taskId, String session);
}
