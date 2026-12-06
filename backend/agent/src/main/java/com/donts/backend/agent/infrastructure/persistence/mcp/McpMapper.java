package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.mcp.dto.McpScope;
import com.donts.backend.agent.application.task.dto.RunLease;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * MCP 连接、设备授权与调用审计 MyBatis Mapper。
 */
@Mapper
public interface McpMapper {
  /**
   * MCP 连接读取投影，凭据仅供受控基础设施解析。
   */
  String SELECT_CONNECTION =
      "SELECT id,owner_id,name,profile,credential,catalog::text,revision,tested_at,error_code,revoked_at,fingerprint,endpoint,auth_mode,credential_expires_at,refresh_credential,oauth_issuer,oauth_token_endpoint FROM agent_mcp_connections ";

  @Select(
      SELECT_CONNECTION
          + "WHERE owner_id=#{owner} AND revoked_at IS NULL ORDER BY created_at,id LIMIT 21")
  List<McpConnectionData> list(String owner);

  @Select(SELECT_CONNECTION + "WHERE owner_id=#{owner} AND id=#{id}")
  McpConnectionData get(String owner, String id);

  @Select(SELECT_CONNECTION + "WHERE owner_id=#{owner} AND id=#{id} FOR UPDATE")
  McpConnectionData lock(String owner, String id);

  @Insert(
      "INSERT INTO agent_mcp_connections(id,owner_id,name,profile,credential,fingerprint,endpoint,auth_mode) VALUES(#{id},#{ownerId},#{name},#{profile},#{credential},#{fingerprint},#{endpoint},#{authMode})")
  void insert(McpConnectionData data);

  @Update(
      "UPDATE agent_mcp_connections SET catalog=CAST(#{catalog} AS jsonb),revision=revision+1,tested_at=clock_timestamp(),error_code=NULL WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  int catalog(String owner, String id, long revision, String catalog);

  @Update(
      "UPDATE agent_mcp_connections SET error_code=#{errorCode} WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL")
  void failed(String owner, String id, long revision, String errorCode);

  @Update(
      "UPDATE agent_mcp_connections SET revoked_at=COALESCE(revoked_at,clock_timestamp()),credential=NULL,credential_expires_at=NULL,refresh_credential=NULL,oauth_refresh_nonce=NULL,oauth_refresh_until=NULL,oauth_state_hash=NULL,oauth_state=NULL WHERE owner_id=#{owner} AND id=#{id}")
  void revoke(String owner, String id);

  @Select(
      """
      SELECT s.connection_id,c.name AS connection_name,s.tool_name,s.catalog_hash,g.id AS grant_id
      FROM agent_task_mcp_business_access s
      JOIN agent_mcp_business_grants g ON g.id=s.grant_id AND g.catalog_hash=s.catalog_hash
      JOIN agent_mcp_connections c ON c.id=s.connection_id
      JOIN agent_tasks t ON t.id=s.task_id AND t.owner_id=s.owner_id AND t.goal_revision=s.goal_revision
      WHERE s.task_id=#{task} AND s.owner_id=#{owner} AND c.owner_id=#{owner}
        AND t.session_digest=#{session} AND c.revoked_at IS NULL AND g.revoked_at IS NULL
        AND c.tested_at IS NOT NULL AND c.error_code IS NULL
      """)
  List<McpScope> scopes(String owner, String task, String session);

  @Insert(
      "INSERT INTO agent_tool_calls(id,task_id,run_id,owner_id,goal_revision,call_kind,call_id,target_id,tool_name,status,input_hash) VALUES(#{id},#{lease.taskId},#{lease.runId},#{lease.ownerId},#{lease.goalRevision},'mcp',#{call},#{connection},#{tool},'started',#{hash}) ON CONFLICT(task_id,goal_revision,call_kind,call_id) WHERE call_kind<>'tool_attempt' DO NOTHING")
  void begin(String id, RunLease lease, String call, String connection, String tool, String hash);

  @Select(
      "SELECT input_hash FROM agent_tool_calls WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_kind='mcp' AND call_id=#{call}")
  String callHash(RunLease lease, String call);

  @Update(
      "UPDATE agent_tool_calls SET status=#{status},result_hash=#{digest},updated_at=clock_timestamp() WHERE owner_id=#{lease.ownerId} AND task_id=#{lease.taskId} AND goal_revision=#{lease.goalRevision} AND call_kind='mcp' AND call_id=#{call} AND target_id=#{connection} AND tool_name=#{tool}")
  int audit(
      RunLease lease, String call, String connection, String tool, String status, String digest);

  @Update(
      "UPDATE agent_mcp_connections SET oauth_state_hash=NULL,oauth_state=NULL WHERE owner_id=#{owner} AND id=#{connection}")
  void clearOAuth(String owner, String connection);

  @Update(
      """
      UPDATE agent_mcp_connections SET revision=revision+1,oauth_refresh_nonce=NULL,oauth_refresh_until=NULL
      WHERE owner_id=#{owner} AND id=#{connection} AND revision=#{revision}
        AND revoked_at IS NULL AND auth_mode='oauth'
      """)
  int advanceOAuth(String owner, String connection, long revision);

  @Update(
      """
      UPDATE agent_mcp_connections
      SET oauth_state_hash=#{stateHash},oauth_state=CAST(#{stateJson} AS jsonb)
      WHERE owner_id=#{owner} AND id=#{connection}
      """)
  void createOAuth(String owner, String connection, String stateHash, String stateJson);

  @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
  @Select(
      value =
          """
      UPDATE agent_mcp_connections
      SET oauth_state=oauth_state || jsonb_build_object('consumedAt', clock_timestamp())
      WHERE oauth_state_hash=#{stateHash}
        AND oauth_state IS NOT NULL
        AND (oauth_state->>'consumedAt') IS NULL
        AND (oauth_state->>'expiresAt')::timestamptz>clock_timestamp()
      RETURNING oauth_state_hash AS state_hash,owner_id,id AS connection_id,oauth_state::text AS state_json
      """,
      affectData = true)
  OAuthConsumedRow consumeOAuth(String stateHash);

  @Update(
      """
      UPDATE agent_mcp_connections
      SET credential=#{tokens.accessCiphertext},credential_expires_at=#{tokens.expiresAt},
          refresh_credential=#{tokens.refreshCiphertext},oauth_issuer=#{pending.issuer},
          oauth_token_endpoint=#{pending.tokenEndpoint},catalog='[]',tested_at=NULL,
          oauth_refresh_nonce=NULL,oauth_refresh_until=NULL,error_code=NULL,revision=revision+1
      WHERE owner_id=#{pending.ownerId} AND id=#{pending.connectionId} AND revision=#{pending.revision}
          AND auth_mode='oauth' AND revoked_at IS NULL
      """)
  int finishOAuth(McpOAuthPending pending, McpOAuthTokens tokens);

  @Update(
      "UPDATE agent_mcp_connections SET oauth_state_hash=NULL,oauth_state=NULL WHERE oauth_state_hash=#{stateHash}")
  void removeOAuthAttempt(String stateHash);

  @Select(
      """
      SELECT EXISTS(SELECT 1 FROM agent_mcp_connections WHERE owner_id=#{owner}
          AND id=#{connection} AND oauth_state_hash IS NOT NULL
          AND oauth_state IS NOT NULL
          AND (oauth_state->>'expiresAt')::timestamptz>clock_timestamp())
      """)
  boolean oauthPending(String owner, String connection);

  @Update(
      """
      UPDATE agent_mcp_connections SET oauth_refresh_nonce=#{nonce},
          oauth_refresh_until=clock_timestamp()+interval '15 seconds'
      WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND auth_mode='oauth'
          AND revoked_at IS NULL AND refresh_credential IS NOT NULL
          AND credential_expires_at<=clock_timestamp()
          AND (oauth_state_hash IS NULL OR oauth_state IS NULL
               OR (oauth_state->>'expiresAt')::timestamptz<=clock_timestamp())
          AND (oauth_refresh_until IS NULL OR oauth_refresh_until<=clock_timestamp())
      """)
  int claimRefresh(String owner, String id, long revision, String nonce);

  /**
   * 原子消费 OAuth state 后返回的连接与状态 JSON 投影。
   *
   * @param stateHash 浏览器 state 摘要
   * @param ownerId 可信账号标识
   * @param connectionId MCP 连接标识
   * @param stateJson 强类型 OAuth 状态 JSONB 载荷
   */
  record OAuthConsumedRow(
      String stateHash, String ownerId, String connectionId, String stateJson) {}

  @Update(
      """
      UPDATE agent_mcp_connections SET credential=#{tokens.accessCiphertext},
          credential_expires_at=#{tokens.expiresAt},refresh_credential=#{tokens.refreshCiphertext},
          oauth_refresh_nonce=NULL,oauth_refresh_until=NULL,revision=revision+1
      WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND revoked_at IS NULL
          AND oauth_refresh_nonce=#{nonce} AND oauth_refresh_until>clock_timestamp()
      """)
  int finishRefresh(String owner, String id, long revision, String nonce, McpOAuthTokens tokens);

  @Update(
      """
      UPDATE agent_mcp_connections SET refresh_credential=CASE WHEN #{invalid} THEN NULL ELSE refresh_credential END,
          credential=CASE WHEN #{invalid} THEN NULL ELSE credential END,
          oauth_refresh_nonce=NULL,oauth_refresh_until=NULL
      WHERE owner_id=#{owner} AND id=#{id} AND revision=#{revision} AND oauth_refresh_nonce=#{nonce}
      """)
  void releaseRefresh(String owner, String id, long revision, String nonce, boolean invalid);
}
