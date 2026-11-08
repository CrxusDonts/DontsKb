package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class NavigationPreferencesIT extends BackendTestSupport {
  private static String createDocument(String token, String title) throws Exception {
    return responseData(request("POST", "/api/v1/documents", token, input(title, "导航正文", null)))
        .get("id")
        .asString();
  }

  private static List<String> ids(JsonNode nodes) {
    List<String> ids = new ArrayList<>();
    for (JsonNode item : nodes) {
      ids.add(item.get("id").asString());
    }
    return ids;
  }

  private static JsonNode find(JsonNode nodes, String id) {
    for (JsonNode item : nodes) {
      if (id.equals(item.get("id").asString())) {
        return item;
      }
    }
    throw new AssertionError("导航结果缺少本次测试文档");
  }

  private static long preferenceRows(String username) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM settings_preferences p JOIN identity_accounts a ON p.owner_id"
                    + " = a.id WHERE a.username = ?")) {
      query.setString(1, username);
      try (ResultSet result = query.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }

  @Test
  void navigationPreservesDocumentRevisionChecksOwnerAndReappearsAfterTrashRestore()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String parent = createDocument(token, "导航父页");
    String child = createDocument(token, "导航孩子");
    assertThat(
            request(
                    "PUT",
                    "/api/v1/document-tree/" + child + "/position",
                    token,
                    Map.of("parentId", parent, "position", 0))
                .statusCode())
        .isEqualTo(200);
    JsonNode original = responseData(request("GET", "/api/v1/documents/" + child, token, null));
    long historyCount = countVersions(child);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + child + "/favorite",
                    other,
                    Map.of("favorite", true))
                .statusCode())
        .isEqualTo(404);
    assertThat(request("POST", "/api/v1/documents/" + child + "/visit", other, null).statusCode())
        .isEqualTo(404);

    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + child + "/favorite",
                    token,
                    Map.of("favorite", true))
                .statusCode())
        .isEqualTo(200);
    JsonNode favorites =
        responseData(request("GET", "/api/v1/navigation", token, null)).get("favorites");
    JsonNode unvisited = find(favorites, child);
    assertThat(unvisited.get("visitedAt").isNull()).isTrue();
    assertThat(unvisited.get("parentId").asString()).isEqualTo(parent);
    assertThat(unvisited.get("position").asInt()).isZero();
    JsonNode visit =
        responseData(request("POST", "/api/v1/documents/" + child + "/visit", token, null));
    assertThat(visit.get("documentId").asString()).isEqualTo(child);
    JsonNode recent =
        find(responseData(request("GET", "/api/v1/navigation", token, null)).get("recent"), child);
    assertThat(recent.get("visitedAt")).isEqualTo(visit.get("visitedAt"));
    assertThat(responseData(request("GET", "/api/v1/documents/" + child, token, null)))
        .isEqualTo(original);
    assertThat(countVersions(child)).isEqualTo(historyCount);

    long revision = original.get("revision").asLong();
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents/" + child + "/trash",
                    token,
                    Map.of("baseRevision", revision))
                .statusCode())
        .isEqualTo(200);
    JsonNode hidden = responseData(request("GET", "/api/v1/navigation", token, null));
    assertThat(ids(hidden.get("favorites"))).doesNotContain(child);
    assertThat(ids(hidden.get("recent"))).doesNotContain(child);
    assertThat(request("POST", "/api/v1/documents/" + child + "/visit", token, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + child + "/favorite",
                    token,
                    Map.of("favorite", false))
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    "/api/v1/trash/" + child + "/restore",
                    token,
                    Map.of("baseRevision", revision + 1))
                .statusCode())
        .isEqualTo(200);
    JsonNode restored = responseData(request("GET", "/api/v1/navigation", token, null));
    JsonNode restoredFavorite = find(restored.get("favorites"), child);
    assertThat(restoredFavorite.get("parentId").isNull()).isTrue();
    assertThat(restoredFavorite.get("visitedAt")).isEqualTo(visit.get("visitedAt"));
    JsonNode treeItem =
        find(responseData(request("GET", "/api/v1/document-tree", token, null)), child);
    assertThat(restoredFavorite.get("position")).isEqualTo(treeItem.get("position"));
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + child + "/favorite",
                    token,
                    Map.of("favorite", false))
                .statusCode())
        .isEqualTo(200);
    JsonNode cancelled = responseData(request("GET", "/api/v1/navigation", token, null));
    assertThat(ids(cancelled.get("favorites"))).doesNotContain(child);
    assertThat(ids(cancelled.get("recent"))).contains(child);
  }

  @Test
  void recentKeepsTwentyVisitsInOrderAndFavoriteInputIsStrict() throws Exception {
    String token = login("outsider");
    List<String> documents = new ArrayList<>();
    for (int index = 0; index < 22; index++) {
      String id = createDocument(token, "最近访问" + index);
      documents.add(id);
      assertThat(request("POST", "/api/v1/documents/" + id + "/visit", token, null).statusCode())
          .isEqualTo(200);
    }
    JsonNode recent = responseData(request("GET", "/api/v1/navigation", token, null)).get("recent");
    assertThat(ids(recent)).containsExactlyElementsOf(documents.subList(2, 22).reversed());
    String id = documents.getFirst();
    for (String body :
        List.of(
            "{}",
            "{\"favorite\":null}",
            "{\"favorite\":\"true\"}",
            "{\"favorite\":false,\"ownerId\":\"alice\"}")) {
      HttpResponse<String> rejected =
          HTTP.send(
              buildRequest(
                  "PUT", "/api/v1/documents/" + id + "/favorite", token, JSON.readTree(body)),
              HttpResponse.BodyHandlers.ofString());
      assertThat(rejected.statusCode()).isEqualTo(400);
      assertThat(responseData(rejected).isNull()).isTrue();
    }
  }

  @Test
  void preferencesAreReadOnlyByDefaultMergeConcurrentFieldsAndSurviveRestart() throws Exception {
    String token = login("features");
    String other = login("bob");
    String path = "/api/v1/settings/preferences";
    assertThat(preferenceRows("features")).isZero();
    JsonNode defaults = responseData(request("GET", path, token, null));
    assertThat(defaults.get("theme").asString()).isEqualTo("system");
    assertThat(defaults.get("documentFont").asString()).isEqualTo("sans");
    assertThat(defaults.get("documentWidth").asString()).isEqualTo("standard");
    assertThat(preferenceRows("features")).isZero();
    assertThat(request("PATCH", path, token, Map.of("theme", "dark")).statusCode()).isEqualTo(200);
    CompletableFuture<HttpResponse<String>> font =
        HTTP.sendAsync(
            buildRequest("PATCH", path, token, Map.of("documentFont", "serif")),
            HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> width =
        HTTP.sendAsync(
            buildRequest("PATCH", path, token, Map.of("documentWidth", "wide")),
            HttpResponse.BodyHandlers.ofString());
    assertThat(font.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(200);
    assertThat(width.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(200);
    JsonNode merged = responseData(request("GET", path, token, null));
    assertThat(merged.get("theme").asString()).isEqualTo("dark");
    assertThat(merged.get("documentFont").asString()).isEqualTo("serif");
    assertThat(merged.get("documentWidth").asString()).isEqualTo("wide");
    assertThat(responseData(request("GET", path, other, null))).isEqualTo(defaults);
    assertThat(preferenceRows("bob")).isZero();
    for (String body :
        List.of(
            "{}",
            "{\"theme\":null}",
            "{\"documentFont\":1}",
            "{\"theme\":\"Dark\"}",
            "{\"readingWidth\":\"wide\"}",
            "{\"documentWidth\":\"full\"}")) {
      HttpResponse<String> rejected = request("PATCH", path, token, JSON.readTree(body));
      assertThat(rejected.statusCode()).isEqualTo(400);
      assertThat(responseData(rejected).isNull()).isTrue();
    }
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(merged);
    stop();
    start();
    assertThat(responseData(request("GET", path, login("features"), null))).isEqualTo(merged);
  }
}
