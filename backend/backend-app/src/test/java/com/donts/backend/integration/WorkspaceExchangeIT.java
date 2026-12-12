package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class WorkspaceExchangeIT extends BackendTestSupport {
  private static Map<String, Object> page(
      String id,
      String title,
      String parent,
      int position,
      String path,
      Map<String, Object> content) {
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("id", id);
    result.put("title", title);
    result.put("parentId", parent);
    result.put("position", position);
    result.put("tags", List.of("离线标签"));
    result.put("path", path);
    result.put("content", content);
    return result;
  }

  private static HttpResponse<String> multipart(
      String token, String path, Map<String, byte[]> files, Map<String, String> fields)
      throws Exception {
    String boundary = "exchange-" + UUID.randomUUID();
    List<HttpRequest.BodyPublisher> parts = new ArrayList<>();
    for (Map.Entry<String, String> field : fields.entrySet()) {
      parts.add(
          HttpRequest.BodyPublishers.ofString(
              "--"
                  + boundary
                  + "\r\nContent-Disposition: form-data; name=\""
                  + field.getKey()
                  + "\"\r\n\r\n"
                  + field.getValue()
                  + "\r\n"));
    }
    for (Map.Entry<String, byte[]> file : files.entrySet()) {
      parts.add(
          HttpRequest.BodyPublishers.ofString(
              "--"
                  + boundary
                  + "\r\nContent-Disposition: form-data; name=\"files\"; filename=\""
                  + file.getKey()
                  + "\"\r\nContent-Type: application/octet-stream\r\n\r\n"));
      parts.add(HttpRequest.BodyPublishers.ofByteArray(file.getValue()));
      parts.add(HttpRequest.BodyPublishers.ofString("\r\n"));
    }
    parts.add(HttpRequest.BodyPublishers.ofString("--" + boundary + "--\r\n"));
    HttpRequest input =
        HttpRequest.newBuilder(URI.create(origin + "/api/v1/exchange" + path))
            .header("Authorization", "Bearer " + token)
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(
                HttpRequest.BodyPublishers.concat(parts.toArray(HttpRequest.BodyPublisher[]::new)))
            .build();
    HttpResponse<String> response = HTTP.send(input, HttpResponse.BodyHandlers.ofString());
    responseData(response);
    return response;
  }

  private static byte[] zip(Map<String, byte[]> files) throws Exception {
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(output)) {
      for (Map.Entry<String, byte[]> file : files.entrySet()) {
        zip.putNextEntry(new ZipEntry(file.getKey()));
        zip.write(file.getValue());
        zip.closeEntry();
      }
    }
    return output.toByteArray();
  }

  private static Map<String, byte[]> unzip(byte[] bytes) throws Exception {
    Map<String, byte[]> result = new LinkedHashMap<>();
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        result.put(entry.getName(), zip.readAllBytes());
      }
    }
    return result;
  }

  private static long countTitle(String title) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement("SELECT count(*) FROM knowledge_documents WHERE title=?")) {
      query.setString(1, title);
      try (ResultSet result = query.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }

  @Test
  void actualNativeArchivePreviewsThenAtomicallyCreatesRekeysTagsResourcesAndExportsSelection()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String source = UUID.randomUUID().toString();
    String child = UUID.randomUUID().toString();
    String resource = UUID.randomUUID().toString();
    String title = "Exchange-" + UUID.randomUUID();
    byte[] png = {4, 5, 6};
    Map<String, Object> image = new LinkedHashMap<>();
    image.put("blockId", "old-image");
    image.put("assetId", resource);
    image.put("filename", "pic.png");
    image.put("mimeType", "image/png");
    image.put("size", png.length);
    image.put("widthPercent", 75);
    image.put("alignment", "center");
    image.put("blockHeight", 320);
    Map<String, Object> content =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(
                    Map.of(
                        "type",
                        "paragraph",
                        "attrs",
                        Map.of("blockId", "old-p"),
                        "content",
                        List.of(
                            Map.of(
                                "type",
                                "text",
                                "text",
                                "完整正文",
                                "marks",
                                List.of(Map.of("type", "bold"))),
                            Map.of(
                                "type",
                                "internalLink",
                                "attrs",
                                Map.of(
                                    "targetDocumentId",
                                    child,
                                    "targetBlockId",
                                    "child-p",
                                    "label",
                                    "子页")))),
                    Map.of("type", "assetImage", "attrs", image))));
    Map<String, Object> childContent =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(
                    Map.of(
                        "type",
                        "paragraph",
                        "attrs",
                        Map.of("blockId", "child-p"),
                        "content",
                        List.of(Map.of("type", "text", "text", "子页正文"))))));
    String tagName = "Import-" + UUID.randomUUID();
    JsonNode originalTag =
        responseData(request("POST", "/api/v1/tags", token, Map.of("name", tagName)));
    Map<String, Object> childPage =
        page(child, title + " child", source, 0, "documents/child.md", childContent);
    childPage.put("tags", List.of("离线标签", tagName.toUpperCase(Locale.ROOT)));
    Map<String, Object> manifest =
        Map.of(
            "formatVersion",
            2,
            "documents",
            List.of(page(source, title, null, 0, "documents/root.md", content), childPage),
            "assets",
            List.of(
                Map.of(
                    "id",
                    resource,
                    "filename",
                    "pic.png",
                    "mimeType",
                    "image/png",
                    "path",
                    "assets/pic.png",
                    "size",
                    png.length,
                    "sha256",
                    HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(png)))));
    byte[] archive =
        zip(
            Map.of(
                "manifest.json",
                JSON.writeValueAsBytes(manifest),
                "documents/root.md",
                "readable".getBytes(StandardCharsets.UTF_8),
                "documents/child.md",
                "child".getBytes(StandardCharsets.UTF_8),
                "assets/pic.png",
                png));
    Map<String, byte[]> files = Map.of("pages.zip", archive);
    HttpResponse<String> preview = multipart(token, "/imports/preview", files, Map.of());
    assertThat(preview.statusCode()).isEqualTo(200);
    JsonNode inspected = responseData(preview);
    assertThat(inspected.get("documents").size()).isEqualTo(2);
    assertThat(inspected.get("assetCount").asInt()).isEqualTo(1);
    assertThat(countTitle(title)).isZero();
    String digest = inspected.get("digest").asString();
    String operation = UUID.randomUUID().toString();
    HttpResponse<String> confirmed =
        multipart(
            token, "/imports/confirm", files, Map.of("digest", digest, "operationId", operation));
    assertThat(confirmed.statusCode()).isEqualTo(201);
    JsonNode receipt = responseData(confirmed);
    assertThat(receipt.get("state").asString()).isEqualTo("completed");
    assertThat(receipt.get("documents").size()).isEqualTo(2);
    assertThat(
            responseData(
                multipart(
                    token,
                    "/imports/confirm",
                    files,
                    Map.of("digest", digest, "operationId", operation))))
        .isEqualTo(receipt);
    assertThat(request("GET", "/api/v1/exchange/imports/" + operation, other, null).statusCode())
        .isEqualTo(404);
    String rootId = receipt.get("documents").get(0).get("id").asString();
    String childId = receipt.get("documents").get(1).get("id").asString();
    JsonNode root = responseData(request("GET", "/api/v1/documents/" + rootId, token, null));
    assertThat(root.get("revision").asLong()).isEqualTo(1);
    assertThat(countVersions(rootId)).isEqualTo(1);
    JsonNode tree = root.get("content").get("editor");
    assertThat(tree.get("content").get(1).get("attrs").get("widthPercent").asInt()).isEqualTo(75);
    assertThat(tree.get("content").get(1).get("attrs").get("blockHeight").asInt()).isEqualTo(320);
    assertThat(
            tree.get("content")
                .get(0)
                .get("content")
                .get(1)
                .get("attrs")
                .get("targetDocumentId")
                .asString())
        .isEqualTo(childId);
    assertThat(tree.toString()).doesNotContain(resource, "old-image", "child-p");
    assertThat(
            responseData(request("GET", "/api/v1/documents/" + rootId + "/tags", token, null))
                .get(0)
                .get("name")
                .asString())
        .isEqualTo("离线标签");
    JsonNode childTags =
        responseData(request("GET", "/api/v1/documents/" + childId + "/tags", token, null));
    assertThat(childTags.size()).isEqualTo(2);
    assertThat(childTags.toString()).contains(originalTag.get("id").asString(), tagName, "离线标签");
    HttpResponse<byte[]> exported =
        HTTP.send(
            buildRequest(
                "POST",
                "/api/v1/exchange/exports",
                token,
                Map.of("documentIds", List.of(rootId), "includeDescendants", true)),
            HttpResponse.BodyHandlers.ofByteArray());
    assertThat(exported.statusCode()).isEqualTo(200);
    assertThat(exported.headers().firstValue("Content-Type").orElseThrow())
        .startsWith("application/zip");
    Map<String, byte[]> exportedFiles = unzip(exported.body());
    JsonNode exportedManifest = JSON.readTree(exportedFiles.get("manifest.json"));
    assertThat(exportedManifest.get("documents").size()).isEqualTo(2);
    assertThat(exportedManifest.get("assets").size()).isEqualTo(1);
    JsonNode exportedPages = exportedManifest.get("documents");
    assertThat(exportedPages.get(0).get("id").asString()).isEqualTo(rootId);
    assertThat(exportedPages.get(0).get("tags").get(0).asString()).isEqualTo("离线标签");
    assertThat(exportedPages.get(1).get("id").asString()).isEqualTo(childId);
    assertThat(exportedPages.get(1).get("parentId").asString()).isEqualTo(rootId);
    HttpResponse<String> secondPreview =
        multipart(token, "/imports/preview", Map.of("again.zip", exported.body()), Map.of());
    assertThat(secondPreview.statusCode()).isEqualTo(200);
    JsonNode again = responseData(secondPreview);
    assertThat(
            again
                .get("documents")
                .get(0)
                .get("content")
                .get("editor")
                .get("content")
                .get(1)
                .get("attrs")
                .get("alignment")
                .asString())
        .isEqualTo("center");
    assertThat(
            multipart(
                    token,
                    "/imports/confirm",
                    files,
                    Map.of("digest", "0".repeat(64), "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(409);
    assertThat(
            request(
                    "POST",
                    "/api/v1/exchange/exports",
                    other,
                    Map.of("documentIds", List.of(rootId), "includeDescendants", false))
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void ordinaryHtmlBeforeMarkdownUsesPerPageMetadataAndPreviewsWithoutWrites() throws Exception {
    String token = login("features");
    String marker = "MixedExchange" + UUID.randomUUID().toString().replace("-", "");
    Map<String, byte[]> files = new LinkedHashMap<>();
    files.put(
        "real.html",
        ("<title>" + marker + " HTML</title><p>真实HTML作品</p>").getBytes(StandardCharsets.UTF_8));
    files.put(
        "real.md", ("# " + marker + " Markdown\n\n真实Markdown正文").getBytes(StandardCharsets.UTF_8));
    JsonNode preview = responseData(multipart(token, "/imports/preview", files, Map.of()));
    assertThat(preview.get("documents").size()).isEqualTo(2);
    assertThat(preview.get("assetCount").asInt()).isEqualTo(1);
    assertThat(countTitle(marker + " HTML")).isZero();
    assertThat(countTitle(marker + " Markdown")).isZero();
    String operation = UUID.randomUUID().toString();
    HttpResponse<String> confirmed =
        multipart(
            token,
            "/imports/confirm",
            files,
            Map.of("digest", preview.get("digest").asString(), "operationId", operation));
    assertThat(confirmed.statusCode()).isEqualTo(201);
    JsonNode receipt = responseData(confirmed);
    assertThat(receipt.get("documents").size()).isEqualTo(2);
    assertThat(receipt.get("uploadedAssetIds").size()).isEqualTo(1);
    String htmlId = receipt.get("documents").get(0).get("id").asString();
    String markdownId = receipt.get("documents").get(1).get("id").asString();
    JsonNode html = responseData(request("GET", "/api/v1/documents/" + htmlId, token, null));
    JsonNode markdown =
        responseData(request("GET", "/api/v1/documents/" + markdownId, token, null));
    assertThat(html.get("content").get("editor").get("content").get(0).get("type").asString())
        .isEqualTo("htmlEmbed");
    assertThat(markdown.get("content").get("editor").toString()).contains("真实Markdown正文");
    assertThat(html.get("revision").asLong()).isEqualTo(1);
    assertThat(markdown.get("revision").asLong()).isEqualTo(1);
    assertThat(countVersions(htmlId)).isEqualTo(1);
    assertThat(countVersions(markdownId)).isEqualTo(1);
  }

  @Test
  void nativeLinkMarksAndManualOnlyFilesRoundTripWithNewIdentityAndRevisionOne() throws Exception {
    String token = login("alice");
    String marker = "NativeLinks" + UUID.randomUUID().toString().replace("-", "");
    Map<String, Object> targetContent =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(
                    Map.of(
                        "type",
                        "paragraph",
                        "attrs",
                        Map.of("blockId", "original-target"),
                        "content",
                        List.of(Map.of("type", "text", "text", "目标正文"))))));
    String target =
        responseData(
                request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    Map.of("title", marker + " Target", "content", targetContent)))
            .get("id")
            .asString();
    Map<String, Object> sourceContent =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(
                    Map.of(
                        "type",
                        "paragraph",
                        "attrs",
                        Map.of("blockId", "original-source"),
                        "content",
                        List.of(
                            Map.of(
                                "type",
                                "text",
                                "text",
                                "有样式的内部链接",
                                "marks",
                                List.of(
                                    Map.of("type", "bold"),
                                    Map.of(
                                        "type",
                                        "link",
                                        "attrs",
                                        Map.of(
                                            "href",
                                            "/documents/"
                                                + target
                                                + "?block=original-target")))))))));
    String source =
        responseData(
                request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    Map.of("title", marker + " Source", "content", sourceContent)))
            .get("id")
            .asString();
    byte[] bytes = "手工附件完整字节".getBytes(StandardCharsets.UTF_8);
    JsonNode asset = uploadAsset(token, "manual.txt", "text/plain", bytes);
    String oldAsset = asset.get("id").asString();
    for (String id : List.of(source, target)) {
      assertThat(
              request(
                      "POST",
                      "/api/v1/documents/" + id + "/attachments",
                      token,
                      Map.of("assetId", oldAsset))
                  .statusCode())
          .isEqualTo(200);
    }
    HttpResponse<byte[]> exported =
        HTTP.send(
            buildRequest(
                "POST",
                "/api/v1/exchange/exports",
                token,
                Map.of("documentIds", List.of(source, target), "includeDescendants", false)),
            HttpResponse.BodyHandlers.ofByteArray());
    assertThat(exported.statusCode()).isEqualTo(200);
    Map<String, byte[]> entries = unzip(exported.body());
    JsonNode manifest = JSON.readTree(entries.get("manifest.json"));
    assertThat(manifest.get("assets").size()).isEqualTo(1);
    assertThat(new String(entries.get("documents/" + source + ".md"), StandardCharsets.UTF_8))
        .contains("./" + target + ".md")
        .doesNotContain("?block=");
    assertThat(new String(entries.get("warnings.json"), StandardCharsets.UTF_8))
        .contains("fragment_not_preserved");
    Map<String, byte[]> files = Map.of("manual-roundtrip.zip", exported.body());
    JsonNode preview = responseData(multipart(token, "/imports/preview", files, Map.of()));
    assertThat(preview.get("assetCount").asInt()).isEqualTo(1);
    JsonNode receipt =
        responseData(
            multipart(
                token,
                "/imports/confirm",
                files,
                Map.of(
                    "digest",
                    preview.get("digest").asString(),
                    "operationId",
                    UUID.randomUUID().toString())));
    String newTarget = null;
    String newSource = null;
    for (JsonNode page : receipt.get("documents")) {
      if (page.get("title").asString().equals(marker + " Target")) {
        newTarget = page.get("id").asString();
      }
      if (page.get("title").asString().equals(marker + " Source")) {
        newSource = page.get("id").asString();
      }
    }
    assertThat(newTarget).isNotNull().isNotEqualTo(target);
    assertThat(newSource).isNotNull().isNotEqualTo(source);
    JsonNode newTargetPage =
        responseData(request("GET", "/api/v1/documents/" + newTarget, token, null));
    String newBlock =
        newTargetPage
            .get("content")
            .get("editor")
            .get("content")
            .get(0)
            .get("attrs")
            .get("blockId")
            .asString();
    JsonNode newSourcePage =
        responseData(request("GET", "/api/v1/documents/" + newSource, token, null));
    JsonNode marks =
        newSourcePage
            .get("content")
            .get("editor")
            .get("content")
            .get(0)
            .get("content")
            .get(0)
            .get("marks");
    assertThat(marks.get(0).get("type").asString()).isEqualTo("bold");
    assertThat(marks.get(1).get("attrs").get("href").asString())
        .isEqualTo("/documents/" + newTarget + "?block=" + newBlock);
    JsonNode sourceFiles =
        responseData(
            request("GET", "/api/v1/documents/" + newSource + "/attachments", token, null));
    JsonNode targetFiles =
        responseData(
            request("GET", "/api/v1/documents/" + newTarget + "/attachments", token, null));
    assertThat(sourceFiles.size()).isEqualTo(1);
    String newAsset = sourceFiles.get(0).get("id").asString();
    assertThat(newAsset).isNotEqualTo(oldAsset).isEqualTo(targetFiles.get(0).get("id").asString());
    HttpResponse<byte[]> downloaded =
        HTTP.send(
            buildRequest("GET", "/api/v1/assets/" + newAsset + "/content", token, null),
            HttpResponse.BodyHandlers.ofByteArray());
    assertThat(downloaded.statusCode()).isEqualTo(200);
    assertThat(downloaded.body()).isEqualTo(bytes);
    assertThat(newSourcePage.get("revision").asLong()).isEqualTo(1);
    assertThat(newTargetPage.get("revision").asLong()).isEqualTo(1);
    assertThat(countVersions(newSource)).isEqualTo(1);
    assertThat(countVersions(newTarget)).isEqualTo(1);
  }

  @Test
  void databaseFailureRollsBackEveryPageHistoryAndProjectionWhileReceiptRecordsFailure()
      throws Exception {
    String token = login("alice");
    String marker = "AtomicExchange" + UUID.randomUUID().toString().replace("-", "");
    String fail = marker + "Fail";
    String first = UUID.randomUUID().toString();
    String second = UUID.randomUUID().toString();
    String resource = UUID.randomUUID().toString();
    byte[] bytes = "原子手工附件".getBytes(StandardCharsets.UTF_8);
    Map<String, Object> content =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(Map.of("type", "paragraph", "attrs", Map.of("blockId", "atomic")))));
    Map<String, Object> a = page(first, marker, null, 0, "a.md", content);
    Map<String, Object> b = page(second, fail, null, 1, "b.md", content);
    a.put("attachmentIds", List.of(resource));
    b.put("attachmentIds", List.of(resource));
    Map<String, Object> manifest =
        Map.of(
            "formatVersion",
            2,
            "documents",
            List.of(a, b),
            "assets",
            List.of(
                Map.of(
                    "id",
                    resource,
                    "filename",
                    "manual.txt",
                    "mimeType",
                    "text/plain",
                    "path",
                    "manual.txt",
                    "size",
                    bytes.length,
                    "sha256",
                    HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)))));
    Map<String, byte[]> files =
        Map.of(
            "atomic.zip",
            zip(
                Map.of(
                    "manifest.json",
                    JSON.writeValueAsBytes(manifest),
                    "a.md",
                    new byte[] {1},
                    "b.md",
                    new byte[] {2},
                    "manual.txt",
                    bytes)));
    JsonNode preview = responseData(multipart(token, "/imports/preview", files, Map.of()));
    String operation = UUID.randomUUID().toString();
    try (Connection connection = database();
        Statement statement = connection.createStatement()) {
      statement.execute(
          "CREATE FUNCTION exchange_test_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF"
              + " EXISTS(SELECT 1 FROM knowledge_documents WHERE id=NEW.document_id AND title='"
              + fail
              + "') THEN RAISE EXCEPTION 'isolated exchange test failure'; END IF; RETURN NEW; END"
              + " $$");
      statement.execute(
          "CREATE TRIGGER exchange_test_reject BEFORE INSERT ON knowledge_document_attachments FOR"
              + " EACH ROW EXECUTE FUNCTION exchange_test_reject()");
      try {
        HttpResponse<String> response =
            multipart(
                token,
                "/imports/confirm",
                files,
                Map.of("digest", preview.get("digest").asString(), "operationId", operation));
        assertThat(response.statusCode()).isEqualTo(500);
        assertThat(countTitle(marker)).isZero();
        assertThat(countTitle(fail)).isZero();
        JsonNode failure =
            responseData(request("GET", "/api/v1/exchange/imports/" + operation, token, null));
        assertThat(failure.get("uploadedAssetIds").size()).isEqualTo(1);
        try (PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM knowledge_document_attachments WHERE asset_id=?")) {
          query.setString(1, failure.get("uploadedAssetIds").get(0).asString());
          try (ResultSet result = query.executeQuery()) {
            result.next();
            assertThat(result.getLong(1)).isZero();
          }
        }
        assertThat(
                responseData(request("GET", "/api/v1/exchange/imports/" + operation, token, null))
                    .get("state")
                    .asString())
            .isEqualTo("failed");
        assertThat(
                multipart(
                        token,
                        "/imports/confirm",
                        files,
                        Map.of(
                            "digest", preview.get("digest").asString(), "operationId", operation))
                    .statusCode())
            .isEqualTo(409);
      } finally {
        statement.execute("DROP TRIGGER exchange_test_reject ON knowledge_document_attachments");
        statement.execute("DROP FUNCTION exchange_test_reject()");
      }
    }
  }
}
