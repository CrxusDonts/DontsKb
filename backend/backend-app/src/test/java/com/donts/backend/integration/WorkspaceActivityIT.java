package com.donts.backend.integration;

import static com.donts.backend.integration.BackendTestSupport.TEST_PASSWORD;
import static com.donts.backend.integration.BackendTestSupport.database;
import static com.donts.backend.integration.BackendTestSupport.input;
import static com.donts.backend.integration.BackendTestSupport.login;
import static com.donts.backend.integration.BackendTestSupport.request;
import static com.donts.backend.integration.BackendTestSupport.responseData;
import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;

/** 从实际 JAR 的鉴权入口验证跨模块聚合，表中时间仅在本次专用数据库构造。 */
@Testcontainers
class WorkspaceActivityIT {
  @Container private static final PostgreSQLContainer POSTGRES = BackendTestSupport.POSTGRES;
  @Container private static final GenericContainer<?> REDIS = BackendTestSupport.REDIS;
  @Container private static final GenericContainer<?> OBJECT_STORE = BackendTestSupport.OBJECTSTORE;

  private static final String ACTIVITY = "/api/v1/workspace/activity";
  private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
  private static final String DOCUMENTS = "/api/v1/documents";
  private static final String PRIVATE = "仅夹具可见的正文或连接凭据";

  @BeforeAll
  static void startRealApplication() throws Exception {
    // 启动一次正式 JAR 并运行真实迁移；四个互相隔离的登录主体只属于本次 PostgreSQL。
    BackendTestSupport.start();
    String hash = new BCryptPasswordEncoder().encode(TEST_PASSWORD);
    try (Connection connection = database()) {
      JdbcTemplate sql = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
      for (String name : List.of("alice", "bob", "features", "outsider")) {
        sql.update(
            "INSERT INTO identity_accounts(id,username,password_hash) VALUES (?,?,?)",
            id(),
            name,
            hash);
      }
    }
  }

  @AfterAll
  static void stopApplication() throws Exception {
    BackendTestSupport.stop();
  }

  @Test
  void deduplicatesByPeriodAndLocalDayAndCountsOnlySettledUsage() throws Exception {
    String token = login("alice");
    String owner = owner(token);
    String outsider = login("outsider");
    String foreignOwner = owner(outsider);
    String document = createPage(token, "初稿");
    String currentTitle = "修改后的标题";
    for (long revision : List.of(1L, 2L)) {
      assertThat(
              request(
                      "PUT",
                      DOCUMENTS + "/" + document,
                      token,
                      input(currentTitle, PRIVATE, revision))
                  .statusCode())
          .isEqualTo(200);
    }
    String trash = createPage(token, "被删除的页面");
    assertThat(
            request(
                    "POST",
                    DOCUMENTS + "/" + trash + "/trash",
                    token,
                    java.util.Map.of("baseRevision", 1))
                .statusCode())
        .isLessThan(300);
    createPage(outsider, "外部页面");
    LocalDate today = LocalDate.now(ZONE);
    LocalDate edits = today.minusDays(5);
    OffsetDateTime midnight = edits.atStartOfDay(ZONE).toOffsetDateTime();
    String conversation;
    try (Connection connection = database()) {
      JdbcTemplate sql = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
      sql.update(
          """
          UPDATE knowledge_document_versions SET saved_at=CASE revision
              WHEN 1 THEN ?::timestamptz WHEN 2 THEN ?::timestamptz ELSE ?::timestamptz END
          WHERE document_id=?
          """,
          midnight.minusDays(3),
          midnight.plusSeconds(1),
          midnight.plusSeconds(2),
          document);
      capture(sql, owner, midnight, false);
      capture(sql, owner, midnight, true);
      capture(sql, foreignOwner, midnight, false);
      sql.update(
          """
          INSERT INTO model_connections(id,provider,endpoint,credential_ref)
          VALUES ('workspace','openai-compatible','https://example.test','server-primary')
          """);
      sql.update(
          """
          INSERT INTO configured_models(id,connection_id,model_name,config_version)
          VALUES ('workspace','workspace','never-dispatched','v')
          """);
      conversation = conversation(sql, owner);
      String task = task(sql, owner, conversation, midnight.minusDays(40));
      model(sql, owner, task, midnight.minusDays(3), "Alpha", true, 1);
      model(sql, owner, task, midnight.plusHours(1), "Beta", false, 2);
      model(sql, owner, task, midnight.plusDays(1), "Beta", false, 2);
      String chat = conversation(sql, owner);
      sql.update(
          """
          INSERT INTO agent_conversation_messages(id,conversation_id,owner_id,role,kind,content,created_at)
          VALUES (?,?,?,'user','user_input',?,?)
          """,
          id(),
          chat,
          owner,
          PRIVATE,
          midnight.plusDays(3));
      sql.update(
          """
          INSERT INTO agent_fork_messages(conversation_id,owner_id,ordinal,role,content,created_at)
          VALUES (?,?,1,'user',?,?)
          """,
          conversation(sql, owner),
          owner,
          PRIVATE,
          midnight.minusDays(60));
      String foreignTask = task(sql, foreignOwner, conversation(sql, foreignOwner), midnight);
      model(sql, foreignOwner, foreignTask, midnight, "不可见的外部模型", true, 1);
    }
    JsonNode week = summary(token, "7d");
    assertThat(week.path("from").asString()).isEqualTo(today.minusDays(6).toString());
    assertThat(week.path("knownTokens").isNull()).isTrue();
    assertThat(week.path("modelRequests").asLong()).isEqualTo(2);
    assertThat(week.path("unknownRequests").asLong()).isEqualTo(2);
    assertThat(week.path("activeDays").asInt()).isEqualTo(1);
    assertThat(week.path("activeConversations").asInt()).isEqualTo(2);
    JsonNode month = summary(token, "30d");
    assertThat(month.path("from").asString()).isEqualTo(today.minusDays(29).toString());
    assertThat(month.path("to").asString()).isEqualTo(today.toString());
    assertThat(month.path("editedPages").asInt()).isOne();
    assertThat(month.path("newCaptures").asInt()).isOne();
    assertThat(month.path("activeDays").asInt()).isEqualTo(2);
    assertThat(month.path("activeConversations").asInt()).isEqualTo(2);
    assertThat(month.path("modelRequests").asLong()).isEqualTo(3);
    assertThat(month.path("unknownRequests").asLong()).isEqualTo(2);
    assertThat(month.path("knownTokens").asLong()).isEqualTo(17);
    assertThat(month.path("topModel").asString()).isEqualTo("Beta");
    JsonNode days = month.path("days");
    assertThat(days).hasSize(4);
    assertThat(days.get(0).path("date").asString()).isEqualTo(edits.minusDays(3).toString());
    assertThat(days.get(0).path("editedPages").asInt()).isOne();
    assertThat(days.get(1).path("date").asString()).isEqualTo(edits.toString());
    assertThat(days.get(1).path("editedPages").asInt()).isOne();
    assertThat(days.get(1).path("activeConversations").asInt()).isOne();
    assertThat(days.get(2).path("date").asString()).isEqualTo(edits.plusDays(1).toString());
    assertThat(days.get(3).path("date").asString()).isEqualTo(edits.plusDays(3).toString());
    assertThat(month.toString()).doesNotContain(PRIVATE, currentTitle, document, conversation);
    JsonNode all = summary(token, "all");
    assertThat(all.path("from").asString()).isEqualTo(today.minusDays(45).toString());
    assertThat(all.path("days")).hasSize(5);

    JsonNode detail = day(token, edits, ZONE.getId(), 1);
    assertThat(detail.path("total").asInt()).isEqualTo(3);
    JsonNode items = detail.path("items");
    assertThat(items.get(0).path("id").asString()).isEqualTo(conversation);
    assertThat(items.get(1).path("id").asString()).isEqualTo(document);
    assertThat(items.get(1).path("title").asString()).isEqualTo(currentTitle);
    assertThat(items.get(2).path("title").asString()).isEqualTo("https://example.test/");
    assertThat(detail.toString()).doesNotContain(PRIVATE, "?token=");
  }

  @Test
  void paginatesAcrossTwentyFiveHourDayWithStableTiesAndHalfOpenBoundaries() throws Exception {
    String token = login("features");
    String owner = owner(token);
    LocalDate fallBack = LocalDate.of(2024, 11, 3);
    String zone = "America/New_York";
    OffsetDateTime start = OffsetDateTime.parse("2024-11-03T04:00Z");
    try (Connection connection = database()) {
      JdbcTemplate sql = new JdbcTemplate(new SingleConnectionDataSource(connection, true));
      sql.update(
          """
          INSERT INTO captures(id,owner_id,kind,raw_text,title,created_at,updated_at)
          SELECT 'tie-'||lpad(i::text,2,'0'),?,'note','','并列',?,? FROM generate_series(1,51) i
          """,
          owner,
          start,
          start);
      capture(sql, owner, start.minusSeconds(1), false);
      capture(sql, owner, start.plusHours(25).minusSeconds(1), false);
      capture(sql, owner, start.plusHours(25), false);
    }
    JsonNode first = day(token, fallBack, zone, 1);
    JsonNode second = day(token, fallBack, zone, 2);
    assertThat(first.path("total").asInt()).isEqualTo(52);
    assertThat(first.path("pageSize").asInt()).isEqualTo(50);
    assertThat(first.path("items")).hasSize(50);
    assertThat(first.path("items").get(1).path("id").asString()).isEqualTo("tie-01");
    assertThat(second.path("items")).hasSize(2);
    assertThat(second.path("items").get(0).path("id").asString()).isEqualTo("tie-50");
    assertThat(second.path("items").get(1).path("id").asString()).isEqualTo("tie-51");
    JsonNode pastEnd = day(token, fallBack, zone, Integer.MAX_VALUE);
    assertThat(pastEnd.path("total").asInt()).isEqualTo(52);
    assertThat(pastEnd.path("items")).isEmpty();
    JsonNode series = data(token, ACTIVITY + "?range=all&timeZone=" + zone).path("days");
    assertThat(series).hasSize(3);
    assertThat(series.get(1).path("newCaptures").asInt()).isEqualTo(52);
  }

  @Test
  void resolvesOnlyNavigationTitlesFromUnnamedPagesNotesAndWebSnapshots() throws Exception {
    String token = login("outsider");
    String owner = owner(token);
    String document =
        responseData(request("POST", DOCUMENTS, token, input("未命名页面", "首句。后面的正文不会出现在标题中。", null)))
            .path("id")
            .asString();
    OffsetDateTime at = OffsetDateTime.parse("2022-08-18T11:00Z");
    String link = id();
    String noteText = "海".repeat(310);
    try (Connection db = database()) {
      JdbcTemplate sql = new JdbcTemplate(new SingleConnectionDataSource(db, true));
      sql.update(
          "UPDATE knowledge_document_versions SET saved_at=? WHERE document_id=?", at, document);
      sql.update(
          """
          INSERT INTO captures(id,owner_id,kind,raw_text,created_at,updated_at)
          VALUES (?,?,'note',?,?,?),(?,?,'link','',?,?)
          """,
          id(),
          owner,
          "\n  " + noteText + "\n不应出现",
          at.plusSeconds(1),
          at,
          link,
          owner,
          at.plusSeconds(2),
          at);
      sql.update(
          """
          INSERT INTO capture_snapshots(capture_id,owner_id,status,origin,title)
          VALUES (?,?,'ready','extension','网页快照标题')
          """,
          link,
          owner);
    }
    JsonNode items = day(token, at.toLocalDate(), "UTC", 1).path("items");
    assertThat(items).hasSize(3);
    assertThat(items.get(0).path("title").asString()).isEqualTo("网页快照标题");
    assertThat(items.get(1).path("title").asString()).isEqualTo("海".repeat(300));
    assertThat(items.get(2).path("title").asString()).isEqualTo("首句。");
  }

  @Test
  void authenticatesValidatesAndPreservesEmptyUsageAndDay() throws Exception {
    String token = login("bob");
    assertThat(request("GET", ACTIVITY + "?range=all&timeZone=UTC", null, null).statusCode())
        .isEqualTo(401);
    for (String invalid :
        List.of(
            "?range=year&timeZone=UTC",
            "?range=all&timeZone=Not/AZone",
            "?range=all",
            "/day?date=2024-02-30&timeZone=UTC",
            "/day?date=2024-01-01&timeZone=UTC&page=0")) {
      assertThat(request("GET", ACTIVITY + invalid, token, null).statusCode()).isEqualTo(400);
    }
    JsonNode empty = summary(token, "all");
    assertThat(empty.path("from").asString()).isEqualTo(LocalDate.now(ZONE).toString());
    assertThat(empty.path("to")).isEqualTo(empty.path("from"));
    assertThat(empty.path("topModel").isNull()).isTrue();
    assertThat(empty.path("knownTokens").isNumber()).isTrue();
    assertThat(empty.path("knownTokens").asLong()).isZero();
    assertThat(empty.path("days")).isEmpty();
  }

  private static JsonNode data(String token, String path) throws Exception {
    var response = request("GET", path, token, null);
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("cache-control")).contains("no-store");
    return responseData(response);
  }

  private static JsonNode summary(String token, String range) throws Exception {
    return data(token, ACTIVITY + "?range=" + range + "&timeZone=" + ZONE.getId());
  }

  private static JsonNode day(String token, LocalDate date, String zone, int page)
      throws Exception {
    return data(token, ACTIVITY + "/day?date=" + date + "&timeZone=" + zone + "&page=" + page);
  }

  private static String owner(String token) throws Exception {
    return data(token, "/api/v1/auth/me").get("id").asString();
  }

  private static String createPage(String token, String title) throws Exception {
    return responseData(request("POST", DOCUMENTS, token, input(title, PRIVATE, null)))
        .get("id")
        .asString();
  }

  private static String id() {
    return UUID.randomUUID().toString();
  }

  private static void capture(
      JdbcTemplate sql, String owner, OffsetDateTime date, boolean trashed) {
    sql.update(
        """
        INSERT INTO captures(id,owner_id,kind,raw_text,source_url,archived,trashed_at,created_at,updated_at)
        VALUES (?,?,'link',?,'https://example.test/?token=private',true,?,?,?)
        """,
        id(),
        owner,
        PRIVATE,
        trashed ? date : null,
        date,
        date);
  }

  private static String conversation(JdbcTemplate sql, String owner) {
    String chat = id();
    sql.update(
        "INSERT INTO agent_conversations(id,owner_id,operation_id,title) VALUES (?,?,?,'对话')",
        chat,
        owner,
        id());
    return chat;
  }

  private static String task(JdbcTemplate sql, String owner, String chat, OffsetDateTime date) {
    String task = id();
    sql.update(
        """
        INSERT INTO agent_tasks(id,conversation_id,owner_id,operation_id,session_digest,goal,original_goal,status,
            model_id,model_version,created_at,budget_epoch)
        VALUES (?,?,?,?,'test','活动','活动','completed','workspace','v',?,2)
        """,
        task,
        chat,
        owner,
        id(),
        date);
    return task;
  }

  private static void model(
      JdbcTemplate sql,
      String owner,
      String task,
      OffsetDateTime date,
      String name,
      boolean settled,
      int epoch) {
    String run = id();
    String request = id();
    sql.update(
        """
        INSERT INTO agent_runs(id,task_id,fencing,status,lease_until,budget_epoch)
        VALUES (?,?,?, 'completed',now(),?)
        """,
        run,
        task,
        sql.queryForObject("SELECT COUNT(*)+1 FROM agent_runs WHERE task_id=?", Long.class, task),
        epoch);
    sql.update(
        """
        INSERT INTO agent_model_request_bindings(request_id,owner_id,task_id,run_id,selection_revision,binding,created_at)
        VALUES (?,?,?,?,1,jsonb_build_object('model',jsonb_build_object('name',?::text),'private',?::text),?)
        """,
        request,
        owner,
        task,
        run,
        name,
        PRIVATE,
        date);
    sql.update(
        """
        INSERT INTO agent_model_reservations(operation_id,owner_id,task_id,run_id,budget_epoch,reserved_output,charged_output,input_tokens,cached_tokens,settled)
        VALUES (?,?,?,?,?,100,?,?,?,?)
        """,
        request,
        owner,
        task,
        run,
        epoch,
        settled ? 7 : 100,
        settled ? 10 : null,
        settled ? 6 : null,
        settled);
  }
}
