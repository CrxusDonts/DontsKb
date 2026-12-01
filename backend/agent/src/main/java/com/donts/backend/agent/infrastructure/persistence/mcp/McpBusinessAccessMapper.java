package com.donts.backend.agent.infrastructure.persistence.mcp;

import com.donts.backend.agent.application.mcp.dto.McpBusinessGrantView;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
interface McpBusinessAccessMapper {
  @Select(
      """
      SELECT EXISTS (
        SELECT 1 FROM agent_proposals p
        JOIN agent_tasks t ON t.id = p.task_id AND t.owner_id = p.owner_id
        JOIN agent_runs r ON r.id = p.run_id AND r.task_id = t.id
        WHERE p.owner_id = #{owner} AND p.id = #{proposal}
          AND t.goal_revision = p.goal_revision AND r.goal_revision = p.goal_revision
          AND t.fence = r.fencing
      )
      """)
  boolean sameFence(String owner, String proposal);

  @Select(
      """
      INSERT INTO agent_mcp_business_grants(id, owner_id, connection_id, resource, catalog_hash, tools)
      VALUES(#{id}, #{owner}, #{connection}, #{resource}, #{catalogHash}, CAST(#{tools} AS jsonb))
      ON CONFLICT (owner_id, connection_id, resource) WHERE revoked_at IS NULL
      DO UPDATE SET catalog_hash = EXCLUDED.catalog_hash, tools = EXCLUDED.tools
      RETURNING id, connection_id, resource, created_at, revoked_at
      """)
  McpBusinessGrantView grant(
      String id,
      String owner,
      String connection,
      String resource,
      String catalogHash,
      String tools);

  @Insert(
      """
      INSERT INTO agent_task_mcp_business_access(task_id, owner_id, goal_revision,
                                                 connection_id, grant_id, tool_name, catalog_hash)
      SELECT t.id, t.owner_id, t.goal_revision, g.connection_id, g.id, tool.name, g.catalog_hash
      FROM agent_tasks t
      JOIN agent_mcp_business_grants g ON g.owner_id = t.owner_id
      JOIN agent_mcp_connections c ON c.id = g.connection_id AND c.owner_id = t.owner_id
      CROSS JOIN LATERAL jsonb_array_elements_text(g.tools) AS tool(name)
      WHERE t.id = #{task} AND t.owner_id = #{owner}
        AND (CAST(#{grant} AS text) IS NULL OR g.id = #{grant})
        AND g.revoked_at IS NULL AND c.revoked_at IS NULL AND c.tested_at IS NOT NULL
        AND c.error_code IS NULL
        AND g.catalog_hash = encode(sha256(convert_to(c.catalog::text, 'UTF8')), 'hex')
      ON CONFLICT (task_id, goal_revision, grant_id, tool_name)
      DO UPDATE SET catalog_hash = EXCLUDED.catalog_hash
      """)
  int attach(String owner, String task, String grant);

  @Select(
      """
      SELECT id, connection_id, resource, created_at, revoked_at
      FROM agent_mcp_business_grants
      WHERE owner_id = #{owner} AND connection_id = #{connection}
      ORDER BY (revoked_at IS NULL) DESC, created_at DESC, id DESC LIMIT 100
      """)
  List<McpBusinessGrantView> grants(String owner, String connection);

  @Select(
      """
      SELECT c.id
      FROM agent_mcp_connections c
      JOIN agent_mcp_business_grants g ON g.owner_id = c.owner_id AND g.connection_id = c.id
      WHERE g.owner_id = #{owner} AND g.id = #{grant}
      FOR UPDATE OF c
      """)
  String lockGrantConnection(String owner, String grant);

  @Update(
      """
      UPDATE agent_mcp_business_grants SET revoked_at = coalesce(revoked_at, clock_timestamp())
      WHERE owner_id = #{owner} AND id = #{grant}
      """)
  int revoke(String owner, String grant);

  @Select(
      "SELECT profile FROM agent_mcp_connections WHERE owner_id = #{owner} AND id = #{connection}")
  String connectionProfile(String owner, String connection);

  @Select(
      """
      SELECT EXISTS (
        SELECT 1 FROM agent_task_mcp_business_access s
        JOIN agent_tasks t ON t.id = s.task_id AND t.owner_id = s.owner_id
                          AND t.goal_revision = s.goal_revision
        JOIN agent_mcp_business_grants g ON g.id = s.grant_id
        JOIN agent_mcp_connections c ON c.id = s.connection_id AND c.owner_id = s.owner_id
        WHERE s.owner_id = #{owner} AND s.task_id = #{task} AND s.connection_id = #{connection}
          AND s.tool_name = #{tool} AND g.resource = #{resource}
          AND g.revoked_at IS NULL AND c.revoked_at IS NULL AND c.tested_at IS NOT NULL
          AND c.error_code IS NULL AND s.catalog_hash = g.catalog_hash
          AND s.catalog_hash = encode(sha256(convert_to(c.catalog::text, 'UTF8')), 'hex')
      )
      """)
  boolean allowed(String owner, String task, String connection, String tool, String resource);
}
