package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.InputStream;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.util.List;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class NativeEditorIT extends BackendTestSupport {
  @Test
  void rejectsPrototypeAndRemovedRootFieldsWithoutChangingDocumentOrHistory() throws Exception {
    String token = login("alice");
    JsonNode initial =
        responseData(request("POST", "/api/v1/documents", token, input("唯一正文协议", "原生内容", null)));
    String path = "/api/v1/documents/" + initial.get("id").asString();
    for (String invalid :
        List.of(
            "{\"schemaVersion\":1,\"root\":{\"type\":\"doc\"}}",
            "{\"schemaVersion\":2,\"root\":{\"type\":\"doc\"}}",
            "{\"schemaVersion\":3,\"root\":{\"type\":\"doc\"}}",
            "{\"schemaVersion\":4,\"root\":null,\"editor\":{\"type\":\"doc\"}}",
            "{\"schemaVersion\":5,\"editor\":{\"type\":\"doc\"}}")) {
      assertThat(
              request(
                      "PUT",
                      path,
                      token,
                      Map.of("title", "不应保存", "baseRevision", 1, "content", JSON.readTree(invalid)))
                  .statusCode())
          .isEqualTo(400);
      assertThat(responseData(request("GET", path, token, null))).isEqualTo(initial);
      assertThat(countVersions(initial.get("id").asString())).isEqualTo(1);
    }
  }

  @Test
  void databaseRejectsPrototypeShapesForCurrentDocumentsAndHistory() throws Exception {
    String token = login("alice");
    JsonNode initial =
        responseData(request("POST", "/api/v1/documents", token, input("数据库正文约束", "当前协议", null)));
    String id = initial.get("id").asString();
    try (Connection connection = database()) {
      for (String table : List.of("knowledge_documents", "knowledge_document_versions")) {
        String identity = table.equals("knowledge_documents") ? "id" : "document_id";
        for (String invalid :
            List.of(
                "{\"schemaVersion\":1,\"root\":{\"type\":\"doc\"}}",
                "{\"schemaVersion\":3,\"root\":{\"type\":\"doc\"}}",
                "{\"schemaVersion\":4,\"root\":null,\"editor\":{\"type\":\"doc\"}}")) {
          try (PreparedStatement update =
              connection.prepareStatement(
                  "UPDATE " + table + " SET content = ?::jsonb WHERE " + identity + " = ?")) {
            update.setString(1, invalid);
            update.setString(2, id);
            assertThatThrownBy(update::executeUpdate)
                .isInstanceOfSatisfying(
                    SQLException.class,
                    error -> assertThat(error.getSQLState()).isEqualTo("23514"));
          }
        }
      }
    }
    assertThat(responseData(request("GET", "/api/v1/documents/" + id, token, null)))
        .isEqualTo(initial);
  }

  @Test
  void initialSchemaRejectsPrototypeInsertsWithoutChangingCurrentContentOrHistory()
      throws Exception {
    String name = "native_schema_probe";
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute("CREATE DATABASE " + name);
    }
    String url = POSTGRES.getJdbcUrl().replace("/" + POSTGRES.getDatabaseName(), "/" + name);
    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();
    String valid = "{\"schemaVersion\":4,\"editor\":{\"type\":\"doc\",\"content\":[]}}";
    try (Connection connection =
            DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword());
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          INSERT INTO identity_accounts(id,username,password_hash)
          VALUES ('schema-owner','schema-owner','not-a-login-password');
          INSERT INTO knowledge_documents(id,owner_id,title,content,search_text,revision,created_at,updated_at)
          VALUES ('native','schema-owner','合法原生内容',
          '{"schemaVersion":4,"editor":{"type":"doc","content":[]}}','',1,now(),now());
          INSERT INTO knowledge_document_versions(document_id,owner_id,revision,title,content,saved_at)
          SELECT id,owner_id,revision,title,content,updated_at FROM knowledge_documents;
          """);
      for (String invalid :
          List.of(
              "{\"schemaVersion\":1,\"root\":{\"type\":\"doc\",\"content\":[]}}",
              "{\"schemaVersion\":4,\"root\":null,\"editor\":{\"type\":\"doc\"}}")) {
        for (String insert :
            List.of(
                "INSERT INTO knowledge_documents(id,owner_id,title,content,search_text,revision,created_at,updated_at) VALUES('rejected','schema-owner','非法正文',?::jsonb,'',1,now(),now())",
                "INSERT INTO knowledge_document_versions(document_id,owner_id,revision,title,content,saved_at) VALUES('native','schema-owner',2,'非法历史',?::jsonb,now())")) {
          try (PreparedStatement rejected = connection.prepareStatement(insert)) {
            rejected.setString(1, invalid);
            assertThatThrownBy(rejected::executeUpdate)
                .isInstanceOfSatisfying(
                    SQLException.class,
                    error -> assertThat(error.getSQLState()).isEqualTo("23514"));
          }
        }
      }
      for (String table : List.of("knowledge_documents", "knowledge_document_versions")) {
        try (ResultSet rows = sql.executeQuery("SELECT content::text,revision FROM " + table)) {
          assertThat(rows.next()).isTrue();
          assertThat(JSON.readTree(rows.getString(1))).isEqualTo(JSON.readTree(valid));
          assertThat(rows.getLong(2)).isEqualTo(1);
          assertThat(rows.next()).isFalse();
        }
      }
    }
  }

  @Test
  void realJarPreservesNativeJsonResourcesHistoryAndCasWithoutChangingEditorFields()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String fixture;
    try (InputStream input =
        getClass().getResourceAsStream("/fixtures/native-editor/complete.json")) {
      fixture = new String(input.readAllBytes(), StandardCharsets.UTF_8);
    }
    List<String> names =
        List.of("image.png", "manual.pdf", "work.html", "diagram.drawio", "preview.png");
    List<String> types =
        List.of("image/png", "application/pdf", "text/html", "text/plain", "image/png");
    List<Integer> sizes = List.of(3, 4, 5, 10, 11);
    for (int index = 0; index < names.size(); index++) {
      JsonNode asset =
          uploadAsset(token, names.get(index), types.get(index), new byte[sizes.get(index)]);
      fixture =
          fixture.replace(
              String.format("%08x-1111-4111-8111-111111111111", index + 1),
              asset.get("id").asString());
    }
    JsonNode editor = JSON.readTree(fixture);
    Map<String, Object> content = Map.of("schemaVersion", 4, "editor", editor);
    HttpResponse<String> created =
        request(
            "POST",
            "/api/v1/documents",
            token,
            Map.of("title", "Native全量JSON", "content", content));
    assertThat(created.statusCode()).isEqualTo(201);
    JsonNode document = responseData(created);
    String id = document.get("id").asString();
    String path = "/api/v1/documents/" + id;
    assertThat(document.get("content").get("editor")).isEqualTo(editor);
    assertThat(responseData(request("GET", path, token, null)).get("content").get("editor"))
        .isEqualTo(editor);
    assertThat(responseData(request("GET", path + "/content-assets", token, null)).size())
        .isEqualTo(5);
    assertThat(request("GET", path, other, null).statusCode()).isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents",
                    other,
                    Map.of("title", "不能借用资源", "content", content))
                .statusCode())
        .isEqualTo(404);
    for (String invalid :
        List.of(
            fixture.replace("\"widthPercent\": 60", "\"widthPercent\": 19"),
            fixture.replace("\"filename\": \"image.png\"", "\"filename\": \"different.png\""),
            fixture.replace("\"type\": \"bold\"", "\"type\": \"unknownMark\""))) {
      assertThat(
              request(
                      "PUT",
                      path,
                      token,
                      Map.of(
                          "baseRevision",
                          1,
                          "title",
                          "拒绝损坏",
                          "content",
                          Map.of("schemaVersion", 4, "editor", JSON.readTree(invalid))))
                  .statusCode())
          .isEqualTo(400);
    }
    assertThat(countVersions(id)).isEqualTo(1);
    assertThat(responseData(request("GET", path, token, null)).get("content").get("editor"))
        .isEqualTo(editor);
    Map<String, Object> empty =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(Map.of("type", "paragraph", "attrs", Map.of("blockId", "empty")))));
    assertThat(
            request("PUT", path, token, Map.of("baseRevision", 1, "title", "临时", "content", empty))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request(
                    "PUT",
                    path,
                    token,
                    Map.of("baseRevision", 1, "title", "冲突", "content", content))
                .statusCode())
        .isEqualTo(409);
    assertThat(responseData(request("GET", path + "/content-assets", token, null)).size()).isZero();
    HttpResponse<String> restored =
        request("POST", path + "/versions/1/restore", token, Map.of("baseRevision", 2));
    assertThat(restored.statusCode()).isEqualTo(200);
    assertThat(responseData(restored).get("revision").asInt()).isEqualTo(3);
    assertThat(responseData(restored).get("content").get("editor")).isEqualTo(editor);
    assertThat(countVersions(id)).isEqualTo(3);
    // 跨行合并覆盖整行时，真实编辑器省略后一行的content；JSONB和历史应原样保留。
    JsonNode spanningEditor =
        JSON.readTree(
            """
          {"type":"doc","content":[{"type":"table","attrs":{"blockId":"merged-table"},"content":[
            {"type":"tableRow","attrs":{"blockId":"merged-first"},"content":[
              {"type":"tableCell","attrs":{"blockId":"merged-cell","rowspan":2,"colspan":2},"content":[
                {"type":"paragraph","attrs":{"blockId":"merged-paragraph"},"content":[{"type":"text","text":"纵向合并"}]}
              ]}]},
            {"type":"tableRow","attrs":{"blockId":"merged-covered"}}
          ]}]}
          """);
    HttpResponse<String> merged =
        request(
            "POST",
            "/api/v1/documents",
            token,
            Map.of(
                "title", "真实合并格", "content", Map.of("schemaVersion", 4, "editor", spanningEditor)));
    assertThat(merged.statusCode()).isEqualTo(201);
    String mergedPath = "/api/v1/documents/" + responseData(merged).get("id").asString();
    assertThat(responseData(request("GET", mergedPath, token, null)).get("content").get("editor"))
        .isEqualTo(spanningEditor);
    assertThat(
            responseData(request("GET", mergedPath + "/versions/1", token, null))
                .get("content")
                .get("editor"))
        .isEqualTo(spanningEditor);
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT content->'editor', search_text, (SELECT count(*) FROM knowledge_document_content_assets WHERE document_id = ?),"
                    + " (SELECT count(*) FROM knowledge_document_version_assets WHERE document_id = ?) FROM knowledge_documents WHERE id = ?")) {
      query.setString(1, id);
      query.setString(2, id);
      query.setString(3, id);
      try (ResultSet rows = query.executeQuery()) {
        assertThat(rows.next()).isTrue();
        assertThat(JSON.readTree(rows.getString(1))).isEqualTo(editor);
        assertThat(rows.getString(2)).contains("引用标签", "图像说明", "manual.pdf", "作品", "左格");
        assertThat(rows.getInt(3)).isEqualTo(5);
        assertThat(rows.getInt(4)).isEqualTo(10);
      }
    }
  }
}
