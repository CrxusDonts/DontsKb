package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpGrantView;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface McpMapper {
  /**
   * MCP 连接读取投影，凭据仅供受控基础设施解析。
   */
  String SELECT_CONNECTION =
      "SELECT id,owner_id,name,profile,credential,catalog::text,revision,tested_at,error_code,revoked_at,fingerprint FROM agent_mcp_connections ";

  @Select(SELECT_CONNECTION + "WHERE owner_id=#{owner} ORDER BY created_at,id LIMIT 21")
  List<McpConnectionData> list(String owner);

  @Select(SELECT_CONNECTION + "WHERE owner_id=#{owner} AND id=#{id}")
  McpConnectionData get(String owner, String id);

  @Select(SELECT_CONNECTION + "WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  McpConnectionData lock(String owner, String id);

  @Select("SELECT id FROM identity_accounts WHERE id=#{owner} FOR UPDATE")
  String owner(String owner);

  @Insert(
      "INSERT INTO agent_mcp_connections(id,owner_id,name,profile,credential,fingerprint) VALUES(#{id},#{ownerId},#{name},#{profile},#{credential},#{fingerprint})")
  void insert(McpConnectionData data);

  @Update(
      "UPDATE agent_mcp_connections SET catalog=CAST(#{catalog} AS jsonb),revision=revision+1,tested_at=clock_timestamp(),error_code=NULL WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  int catalog(String owner, String id, long revision, String catalog);

  @Update(
      "UPDATE agent_mcp_connections SET error_code='connection_unavailable' WHERE owner_id=#{owner} AND id=#{id}")
  void failed(String owner, String id);

  @Update(
      "UPDATE agent_mcp_connections SET revoked_at=COALESCE(revoked_at,clock_timestamp()),credential=NULL WHERE owner_id=#{owner} AND id=#{id}")
  void revoke(String owner, String id);

  @Select(
      "SELECT id,connection_id,tool_name,resource_scope,created_at,expires_at,revoked_at,session_digest=#{session} AS current_device FROM agent_mcp_grants WHERE owner_id=#{owner} AND connection_id=#{id} ORDER BY created_at DESC,id DESC LIMIT 100")
  List<McpGrantView> grants(String owner, String id, String session);

  @Select(
      "SELECT id,connection_id,tool_name,resource_scope,created_at,expires_at,revoked_at,session_digest=#{session} AS current_device FROM agent_mcp_grants WHERE owner_id=#{owner} AND connection_id=#{connection} AND id=#{operation}")
  McpGrantView grantByOperation(String owner, String connection, String operation, String session);

  @Insert(
      "INSERT INTO agent_mcp_grants(id,owner_id,connection_id,tool_name,session_digest,resource_scope,expires_at) VALUES(#{operation},#{owner},#{id},#{tool},#{session},#{scope},now()+#{seconds}*interval '1 second') ON CONFLICT(id) DO NOTHING")
  void grant(
      String owner,
      String id,
      String operation,
      String tool,
      String session,
      int seconds,
      String scope);

  @Select("SELECT connection_id FROM agent_mcp_grants WHERE owner_id=#{owner} AND id=#{id}")
  String grantConnection(String owner, String id);

  @Update(
      "UPDATE agent_mcp_grants SET revoked_at=COALESCE(revoked_at,clock_timestamp()) WHERE owner_id=#{owner} AND id=#{id}")
  void revokeGrant(String owner, String id);

  @Select(
      "SELECT g.id,g.connection_id,g.tool_name,g.resource_scope,g.created_at,g.expires_at,g.revoked_at,true AS current_device FROM agent_mcp_grants g JOIN agent_mcp_connections c ON c.id=g.connection_id WHERE g.owner_id=#{owner} AND g.session_digest=#{session} AND g.revoked_at IS NULL AND c.revoked_at IS NULL AND g.expires_at>clock_timestamp() ORDER BY g.created_at DESC LIMIT 100")
  List<McpGrantView> active(String owner, String session);

  @Insert(
      "INSERT INTO agent_task_mcp_tools(task_id,connection_id,tool_name,catalog_hash,grant_id) VALUES(#{task},#{connection},#{tool},#{hash},#{grant}) ON CONFLICT DO NOTHING")
  void freeze(String task, String connection, String tool, String hash, String grant);

  @Select(
      "SELECT s.connection_id,c.name AS connection_name,s.tool_name,s.catalog_hash,s.grant_id FROM agent_task_mcp_tools s JOIN agent_mcp_connections c ON c.id=s.connection_id JOIN agent_mcp_grants g ON g.id=s.grant_id WHERE s.task_id=#{task} AND c.owner_id=#{owner} AND c.revoked_at IS NULL AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND g.session_digest=#{session}")
  List<McpScope> scopes(String owner, String task, String session);

  @Insert(
      "INSERT INTO agent_mcp_calls(id,task_id,run_id,owner_id,goal_revision,call_id,connection_id,tool_name,status,input_hash) VALUES(#{id},#{lease.taskId},#{lease.runId},#{lease.ownerId},#{lease.goalRevision},#{call},#{connection},#{tool},'started',#{hash}) ON CONFLICT(task_id,goal_revision,call_id) DO NOTHING")
  void begin(
      String id, ExecutionLease lease, String call, String connection, String tool, String hash);

  @Select(
      "SELECT input_hash FROM agent_mcp_calls WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call}")
  String callHash(ExecutionLease lease, String call);

  @Update(
      "UPDATE agent_mcp_calls SET status=#{status},result_hash=#{digest},updated_at=clock_timestamp() WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_id=#{call} AND connection_id=#{connection} AND tool_name=#{tool}")
  int audit(
      ExecutionLease lease,
      String call,
      String connection,
      String tool,
      String status,
      String digest);
}
