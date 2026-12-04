package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Objects;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

/** 在专用库验证旧会话、分支文字和定时运行经过增量迁移后的归属。 */
class AgentUxMigrationIT {
  @Test
  void upgradingV23PreservesAmbiguousReferencesAndTheOriginalOccurrence() throws Exception {
    String url = Objects.requireNonNull(System.getenv("TEST_DATABASE_URL"));
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/rich_content_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit isolated upgrade database required");
    }
    String user = Objects.requireNonNull(System.getenv("TEST_DATABASE_USER"));
    String password = Objects.requireNonNull(System.getenv("TEST_DATABASE_PASSWORD"));
    var migrations = Flyway.configure().dataSource(url, user, password).cleanDisabled(true);
    migrations.target("23").load().migrate();
    try (var connection = DriverManager.getConnection(url, user, password);
        var sql = connection.createStatement()) {
      sql.execute(
          """
          INSERT INTO identity_accounts(id,username,password_hash) VALUES('owner','fixture-owner','fixture');
          INSERT INTO model_connections(id,provider,endpoint,credential_ref)
            VALUES('connection','openai-compatible','https://example.invalid','server-primary');
          INSERT INTO configured_models(id,connection_id,model_name,config_version)
            VALUES('model','connection','fixture','1');
          INSERT INTO agent_conversations(id,owner_id,operation_id,title)
            VALUES('conversation','owner','creation','示例');
          INSERT INTO agent_conversation_messages(id,owner_id,conversation_id,role,kind,content,references_json)
            VALUES('doc-msg','owner','conversation','user','user_input','附带旧版',
              '[{"refType":"document","documentId":"document","revision":3}]'),
              ('capture-msg','owner','conversation','user','user_input','旧收集',
              '[{"refType":"capture","captureId":"capture","revision":2}]');
          INSERT INTO agent_tasks(id,owner_id,conversation_id,operation_id,session_digest,original_goal,goal,goal_revision,status,model_id,model_version)
            VALUES('creator','owner','conversation','first','digest','计划','计划',1,'completed','model','1'),
              ('triggered','owner','conversation','second','digest','触发原指令','新目标',2,'blocked','model','1');
          INSERT INTO agent_schedules(id,owner_id,conversation_id,created_by_task_id,session_digest,instruction,type,run_at,time_zone,status)
            VALUES('schedule','owner','conversation','creator','digest','触发原指令','once',now(),'UTC','completed');
          INSERT INTO agent_schedule_occurrences(task_id,schedule_id,scheduled_for)
            VALUES('triggered','schedule',now());
          INSERT INTO agent_task_materials(id,task_id,owner_id,document_id,title,revision,sha256,characters,byte_size,body,read_characters)
            VALUES('read-r1','creator','owner','document','旧文章',3,repeat('0',64),4,4,'test',4),
              ('uncertain','triggered','owner','document','旧文章',3,repeat('0',64),4,4,'test',4);
          """);
      String inputs =
          value(
              connection,
              "SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM agent_conversation_messages m");
      String schedule = value(connection, "SELECT to_jsonb(s) FROM agent_schedules s");
      String run = value(connection, "SELECT to_jsonb(o) FROM agent_schedule_occurrences o");
      var upgraded = migrations.target("24").load();
      assertThat(upgraded.migrate().migrationsExecuted).isOne();
      upgraded.validate();
      assertThat(upgraded.migrate().migrationsExecuted).isZero();
      assertThat(
              value(
                  connection,
                  "SELECT jsonb_agg(to_jsonb(m)-'sent_references' ORDER BY id) FROM agent_conversation_messages m"))
          .isEqualTo(inputs);
      assertThat(
              value(
                  connection,
                  "SELECT count(*) FROM agent_conversation_messages WHERE sent_references <> '[]'::jsonb"))
          .isEqualTo("0");
      assertThat(value(connection, "SELECT to_jsonb(s) FROM agent_schedules s"))
          .isEqualTo(schedule);
      assertThat(value(connection, "SELECT to_jsonb(o) FROM agent_schedule_occurrences o"))
          .isEqualTo(run);
      assertThat(
              value(
                  connection, "SELECT string_agg(material_id,',') FROM agent_task_material_reads"))
          .isEqualTo("read-r1");
      assertThat(
              value(
                  connection,
                  "SELECT read_characters FROM agent_task_materials WHERE id='uncertain'"))
          .isEqualTo("4");
      sql.execute(
          "INSERT INTO agent_conversation_messages(id,owner_id,conversation_id,role,kind,content) VALUES('old-server','owner','conversation','user','user_input','旧版写入')");
      assertThat(
              value(
                  connection,
                  "SELECT sent_references FROM agent_conversation_messages WHERE id='old-server'"))
          .isEqualTo("[]");
      sql.execute(
          "INSERT INTO agent_fork_messages(conversation_id,owner_id,ordinal,role,content,created_at)"
              + " VALUES('conversation','owner',1,'user','旧分支文字',now())");
      var current = migrations.target("25").load();
      assertThat(current.migrate().migrationsExecuted).isOne();
      current.validate();
      assertThat(value(connection, "SELECT role FROM agent_fork_messages WHERE ordinal=1"))
          .isEqualTo("user");
      assertThat(value(connection, "SELECT to_jsonb(o) FROM agent_schedule_occurrences o"))
          .isEqualTo(run);
      sql.execute(
          "INSERT INTO agent_fork_messages(conversation_id,owner_id,ordinal,role,content,created_at)"
              + " VALUES('conversation','owner',2,'system','已核实的定时指令',now())");

      // 插入 V17 前无 basis 的 ready link 收集记录，验证 V27 增量迁移自动订正与表下线。
      sql.execute(
          "INSERT INTO captures(id,owner_id,kind,raw_text,source_url,source_hostname,created_at,updated_at)"
              + " VALUES('legacy-link','owner','link','https://legacy.example','https://legacy.example','legacy.example',now(),now())");
      sql.execute(
          "INSERT INTO capture_enrichments(capture_id,owner_id,status,summary,model_name,basis)"
              + " VALUES('legacy-link','owner','ready','幻觉摘要','legacy-model',NULL)");
      var latest = migrations.target(org.flywaydb.core.api.MigrationVersion.LATEST).load();
      assertThat(latest.migrate().migrationsExecuted).isEqualTo(2);
      latest.validate();
      assertThat(latest.migrate().migrationsExecuted).isZero();
      assertThat(
              value(
                  connection,
                  "SELECT status FROM capture_enrichments WHERE capture_id='legacy-link'"))
          .isEqualTo("skipped");
      assertThat(
              value(
                  connection,
                  "SELECT error_code FROM capture_enrichments WHERE capture_id='legacy-link'"))
          .isEqualTo("insufficient_material");
      assertThat(
              value(
                  connection,
                  "SELECT to_regclass('public.configured_models') IS NULL AND to_regclass('public.model_connections') IS NULL AND to_regclass('public.agent_model_settings') IS NULL AND to_regclass('public.agent_task_mcp_tools') IS NULL AND to_regclass('public.agent_mcp_grants') IS NULL"))
          .isEqualTo("t");
    }
  }

  private static String value(Connection connection, String query) throws SQLException {
    try (var statement = connection.createStatement();
        var rows = statement.executeQuery(query)) {
      assertThat(rows.next()).isTrue();
      return rows.getString(1);
    }
  }
}
