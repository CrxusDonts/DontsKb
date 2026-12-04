package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class CaptureSearchIT extends BackendTestSupport {
  @Test
  void listsAndSearchesOnlyReadyEnrichmentsWithEvidenceForLinks() throws Exception {
    String token = login("alice");
    String owner =
        responseData(request("GET", "/api/v1/auth/me", token, null)).get("id").asString();
    String unsupported;
    String supported;
    String nonLink;
    try (Connection connection = database()) {
      unsupported = insertCapture(connection, owner, "link", "original-user-material");
      supported = insertCapture(connection, owner, "link", "independent source");
      nonLink = insertCapture(connection, owner, "image", "");
      String stale = insertCapture(connection, owner, "link", "another source");
      insertEnrichment(
          connection,
          owner,
          unsupported,
          "skipped",
          null,
          "old-summary-token original-user-material",
          "old-caption-token");
      insertEnrichment(
          connection, owner, supported, "ready", "web_lookup", "supported-summary-token", null);
      insertEnrichment(connection, owner, nonLink, "ready", null, null, "image-caption-token");
      insertEnrichment(
          connection,
          owner,
          stale,
          "failed",
          "web_lookup",
          "failed-output-token",
          "failed-caption-token");
      try (PreparedStatement sql =
          connection.prepareStatement(
              """
              INSERT INTO public.capture_snapshots
                (capture_id, owner_id, status, origin, readable_markdown, fetched_at)
              VALUES (?, ?, 'ready', 'extension', 'Snapshot-original-token', now())
              """)) {
        sql.setString(1, unsupported);
        sql.setString(2, owner);
        sql.executeUpdate();
      }
    }

    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/" + unsupported + "/tags",
                    token,
                    Map.of("name", "user-tag-token"))
                .statusCode())
        .isEqualTo(200);
    assertAbsent(token, "old-summary-token");
    assertAbsent(token, "old-caption-token");
    assertAbsent(token, "failed-caption-token");
    assertAbsent(token, "failed-output-token");
    assertSearch(token, "supported-summary-token", supported, "note");
    assertSearch(token, "image-caption-token", nonLink, "note");
    assertSearch(token, "original-user-material", unsupported, "raw");
    assertSearch(token, "Snapshot-original-token", unsupported, "raw");
    assertSearch(token, "user-tag-token", unsupported, "note");

    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "SELECT status, basis, summary FROM public.capture_enrichments WHERE capture_id = ?")) {
      sql.setString(1, unsupported);
      try (ResultSet row = sql.executeQuery()) {
        assertThat(row.next()).isTrue();
        assertThat(row.getString("status")).isEqualTo("skipped");
        assertThat(row.getString("basis")).isNull();
        assertThat(row.getString("summary")).isEqualTo("old-summary-token original-user-material");
      }
    }
  }

  private static String insertCapture(Connection connection, String owner, String kind, String raw)
      throws Exception {
    String id = UUID.randomUUID().toString();
    try (PreparedStatement sql =
        connection.prepareStatement(
            """
            INSERT INTO public.captures
              (id, owner_id, kind, raw_text, source_url, source_hostname, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, now(), now())
            """)) {
      sql.setString(1, id);
      sql.setString(2, owner);
      sql.setString(3, kind);
      sql.setString(4, raw);
      boolean link = "link".equals(kind);
      sql.setString(5, link ? "https://example.test/" + id : null);
      sql.setString(6, link ? "example.test" : null);
      sql.executeUpdate();
    }
    return id;
  }

  private static void insertEnrichment(
      Connection connection,
      String owner,
      String id,
      String status,
      String basis,
      String summary,
      String caption)
      throws Exception {
    try (PreparedStatement sql =
        connection.prepareStatement(
            """
            INSERT INTO public.capture_enrichments
              (capture_id, owner_id, status, basis, summary, image_caption, enriched_at)
            VALUES (?, ?, ?, ?, ?, ?, now())
            """)) {
      sql.setString(1, id);
      sql.setString(2, owner);
      sql.setString(3, status);
      sql.setString(4, basis);
      sql.setString(5, summary);
      sql.setString(6, caption);
      sql.executeUpdate();
    }
  }

  private static JsonNode list(String token, String query) throws Exception {
    return responseData(request("GET", "/api/v1/captures?view=all&q=" + query, token, null))
        .get("items");
  }

  private static JsonNode search(String token, String query) throws Exception {
    return responseData(request("GET", "/api/v1/search?scope=captures&q=" + query, token, null))
        .get("items");
  }

  private static void assertAbsent(String token, String query) throws Exception {
    assertThat(list(token, query)).isEmpty();
    assertThat(search(token, query)).isEmpty();
  }

  private static void assertSearch(String token, String query, String id, String matchedBy)
      throws Exception {
    JsonNode inbox = list(token, query);
    assertThat(inbox).hasSize(1);
    assertThat(inbox.get(0).get("id").asString()).isEqualTo(id);
    JsonNode global = search(token, query);
    assertThat(global).hasSize(1);
    JsonNode hit = global.get(0);
    assertThat(hit.get("captureId").asString()).isEqualTo(id);
    assertThat(hit.get("snippet").asString()).isEqualTo(query);
    assertThat(hit.get("matchedBy").asString()).isEqualTo(matchedBy);
  }
}
