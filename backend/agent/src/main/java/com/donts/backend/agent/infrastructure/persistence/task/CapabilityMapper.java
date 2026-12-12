package com.donts.backend.agent.infrastructure.persistence.task;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface CapabilityMapper {
  @Update(
      "UPDATE agent_tasks SET attributes=jsonb_set(attributes,'{capabilities}',CAST(#{snapshot} AS jsonb),true) WHERE owner_id=#{ownerId} AND id=#{taskId} AND NOT jsonb_exists(attributes,'capabilities')")
  int insert(String ownerId, String taskId, String snapshot);

  @Update(
      """
      UPDATE agent_tasks SET attributes=jsonb_set(attributes,'{capabilities}',CAST(#{snapshot} AS jsonb),true)
      WHERE owner_id=#{ownerId} AND id=#{taskId} AND goal_revision=#{revision}
        AND workflow_input IS NULL AND jsonb_exists(attributes,'capabilities')
      """)
  int restrictToReadOnly(String ownerId, String taskId, long revision, String snapshot);

  @Select(
      "SELECT (attributes->'capabilities')::text FROM agent_tasks WHERE owner_id=#{ownerId} AND id=#{taskId} AND jsonb_exists(attributes,'capabilities')")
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
