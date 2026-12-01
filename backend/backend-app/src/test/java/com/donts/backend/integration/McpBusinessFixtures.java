package com.donts.backend.integration;

import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/** 低层运行测试已探测目录的专用数据库授权夹具。 */
final class McpBusinessFixtures {
  private McpBusinessFixtures() {}

  static String authorize(JdbcTemplate jdbc, String owner, String connection, String tool) {
    String id = UUID.randomUUID().toString();
    jdbc.update(
        """
        INSERT INTO agent_mcp_business_grants(id, owner_id, connection_id, resource, catalog_hash, tools)
        SELECT ?, owner_id, id, 'connection', encode(sha256(convert_to(catalog::text, 'UTF8')), 'hex'),
               CAST(? AS jsonb)
        FROM agent_mcp_connections WHERE owner_id = ? AND id = ?
        ON CONFLICT (owner_id, connection_id, resource) WHERE revoked_at IS NULL
        DO UPDATE SET tools = agent_mcp_business_grants.tools || EXCLUDED.tools
        """,
        id,
        JsonUtils.toJson(List.of(tool)),
        owner,
        connection);
    return jdbc.queryForObject(
        "SELECT id FROM agent_mcp_business_grants WHERE owner_id = ? AND connection_id = ? AND revoked_at IS NULL",
        String.class,
        owner,
        connection);
  }
}
