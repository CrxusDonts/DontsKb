package com.donts.backend.application.activity;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

/** 验证工作区活动 Mapper 直接查询各业务基表且不依赖已移除的数据库视图。 */
class WorkspaceActivityMapperSqlTest {
  private static final Instant START = Instant.parse("2026-12-01T00:00:00Z");
  private static final Instant END = Instant.parse("2026-12-08T00:00:00Z");

  @Test
  void bindsAllActivityQueriesDirectlyAgainstBaseTablesWithoutViews() {
    Configuration cfg = new Configuration();
    cfg.setMapUnderscoreToCamelCase(true);
    cfg.addMapper(WorkspaceActivityMapper.class);

    Map<String, Object> rangeParams = new HashMap<>();
    rangeParams.put("owner", "owner-1");
    rangeParams.put("start", START);
    rangeParams.put("end", END);
    rangeParams.put("zone", "Asia/Shanghai");

    String countsSql =
        cfg.getMappedStatement(WorkspaceActivityMapper.class.getName() + ".counts")
            .getBoundSql(rangeParams)
            .getSql();
    assertBaseTablesOnly(countsSql);
    assertThat(countsSql)
        .contains(
            "knowledge_document_versions",
            "knowledge_documents",
            "captures",
            "agent_conversation_messages",
            "agent_tasks",
            "agent_model_calls",
            "agent_conversations",
            "GROUP BY GROUPING SETS ((date), ())");

    String modelsSql =
        cfg.getMappedStatement(WorkspaceActivityMapper.class.getName() + ".models")
            .getBoundSql(rangeParams)
            .getSql();
    assertBaseTablesOnly(modelsSql);
    assertThat(modelsSql)
        .contains(
            "agent_model_calls",
            "agent_tasks",
            "agent_conversations",
            "mc.binding #>> '{model,name}'",
            "mc.settled");

    String countDaySql =
        cfg.getMappedStatement(WorkspaceActivityMapper.class.getName() + ".countDay")
            .getBoundSql(rangeParams)
            .getSql();
    assertBaseTablesOnly(countDaySql);
    assertThat(countDaySql).contains("COUNT(DISTINCT (kind,id))");

    Map<String, Object> itemParams = new HashMap<>(rangeParams);
    itemParams.put("limit", 50);
    itemParams.put("offset", 0L);
    String itemsSql =
        cfg.getMappedStatement(WorkspaceActivityMapper.class.getName() + ".items")
            .getBoundSql(itemParams)
            .getSql();
    assertBaseTablesOnly(itemsSql);
    assertThat(itemsSql)
        .contains(
            "page AS MATERIALIZED",
            "knowledge_documents",
            "d.search_text",
            "未命名页面",
            "LIMIT ? OFFSET ?");
  }

  private static void assertBaseTablesOnly(String sql) {
    assertThat(sql)
        .doesNotContain(
            "agent_workspace_model_requests",
            "agent_workspace_activity",
            "capture_workspace_activity",
            "knowledge_workspace_activity",
            "knowledge_workspace_unnamed_titles",
            "workspace_object_activity");
  }
}
