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
      "SELECT s.connection_id,c.name AS connection_name,s.tool_name,s.catalog_hash,s.grant_id,g.resource_scope FROM agent_task_mcp_tools s JOIN agent_tasks t ON t.id=s.task_id JOIN agent_mcp_connections c ON c.id=s.connection_id JOIN agent_mcp_grants g ON g.id=s.grant_id WHERE t.id=#{taskId} AND t.owner_id=#{ownerId} AND t.session_digest=#{session} AND c.owner_id=#{ownerId} AND g.owner_id=#{ownerId} AND g.session_digest=#{session} AND c.revoked_at IS NULL AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()")
  List<AdmissionMcpScope> frozenScopes(String ownerId, String taskId, String session);
}
