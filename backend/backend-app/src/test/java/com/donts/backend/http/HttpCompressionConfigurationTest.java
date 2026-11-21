package com.donts.backend.http;

import static org.assertj.core.api.Assertions.assertThat;

import com.zaxxer.hikari.HikariConfig;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.zip.GZIPInputStream;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.tomcat.TomcatWebServer;
import org.springframework.boot.tomcat.autoconfigure.servlet.TomcatServletWebServerAutoConfiguration;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.context.servlet.AnnotationConfigServletWebApplicationContext;

class HttpCompressionConfigurationTest {
  @Test
  void applicationDefaultsCompressJsonAndSkipSseAndBinaryStreams() {
    String largeJson = "{\"payload\":\"" + "a".repeat(2048) + "\"}";
    String smallJson = "{\"ok\":true}";
    String sseBody = "data: " + "x".repeat(2048) + "\n\n";
    byte[] binaryBody = "b".repeat(2048).getBytes(StandardCharsets.UTF_8);

    new WebApplicationContextRunner(AnnotationConfigServletWebApplicationContext::new)
        .withInitializer(new ConfigDataApplicationContextInitializer())
        .withPropertyValues("server.port=0", "server.address=127.0.0.1")
        .withConfiguration(AutoConfigurations.of(TomcatServletWebServerAutoConfiguration.class))
        .run(
            context -> {
              assertThat(context).hasNotFailed();
              HikariConfig hikari =
                  Binder.get(context.getEnvironment())
                      .bind("spring.datasource.hikari", HikariConfig.class)
                      .get();
              assertThat(hikari.getDataSourceProperties())
                  .containsEntry("reWriteBatchedInserts", "true")
                  .containsEntry("preparedStatementCacheQueries", "256")
                  .containsEntry("tcpKeepAlive", "true");

              TomcatServletWebServerFactory factory =
                  context.getBean(TomcatServletWebServerFactory.class);
              TomcatWebServer server =
                  (TomcatWebServer)
                      factory.getWebServer(
                          servletContext -> {
                            servletContext
                                .addServlet(
                                    "json-large",
                                    fixedServlet(
                                        "application/json",
                                        largeJson.getBytes(StandardCharsets.UTF_8)))
                                .addMapping("/json-large");
                            servletContext
                                .addServlet(
                                    "json-small",
                                    fixedServlet(
                                        "application/json",
                                        smallJson.getBytes(StandardCharsets.UTF_8)))
                                .addMapping("/json-small");
                            servletContext
                                .addServlet(
                                    "sse-stream",
                                    fixedServlet(
                                        "text/event-stream",
                                        sseBody.getBytes(StandardCharsets.UTF_8)))
                                .addMapping("/sse");
                            servletContext
                                .addServlet(
                                    "binary-stream",
                                    fixedServlet("application/octet-stream", binaryBody))
                                .addMapping("/binary");
                            servletContext
                                .addServlet(
                                    "zip-stream", fixedServlet("application/zip", binaryBody))
                                .addMapping("/zip");
                          });
              try {
                server.start();
                try (HttpClient http =
                    HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build()) {
                  HttpResponse<byte[]> compressed =
                      requestGzip(http, server.getPort(), "/json-large");
                  assertThat(compressed.statusCode()).isEqualTo(200);
                  assertThat(compressed.headers().firstValue("Content-Encoding")).contains("gzip");
                  assertThat(gunzip(compressed.body())).isEqualTo(largeJson);

                  HttpResponse<byte[]> small = requestGzip(http, server.getPort(), "/json-small");
                  assertThat(small.statusCode()).isEqualTo(200);
                  assertThat(small.headers().firstValue("Content-Encoding")).isEmpty();
                  assertThat(new String(small.body(), StandardCharsets.UTF_8)).isEqualTo(smallJson);

                  HttpResponse<byte[]> sse = requestGzip(http, server.getPort(), "/sse");
                  assertThat(sse.statusCode()).isEqualTo(200);
                  assertThat(sse.headers().firstValue("Content-Encoding")).isEmpty();
                  assertThat(new String(sse.body(), StandardCharsets.UTF_8)).isEqualTo(sseBody);

                  HttpResponse<byte[]> binary = requestGzip(http, server.getPort(), "/binary");
                  assertThat(binary.statusCode()).isEqualTo(200);
                  assertThat(binary.headers().firstValue("Content-Encoding")).isEmpty();
                  assertThat(binary.body()).isEqualTo(binaryBody);

                  HttpResponse<byte[]> zip = requestGzip(http, server.getPort(), "/zip");
                  assertThat(zip.statusCode()).isEqualTo(200);
                  assertThat(zip.headers().firstValue("Content-Encoding")).isEmpty();
                  assertThat(zip.body()).isEqualTo(binaryBody);
                }
              } finally {
                server.stop();
                server.destroy();
              }
            });
  }

  private static HttpServlet fixedServlet(String contentType, byte[] body) {
    return new HttpServlet() {
      @Override
      protected void doGet(HttpServletRequest request, HttpServletResponse response)
          throws IOException {
        response.setContentType(contentType);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getOutputStream().write(body);
      }
    };
  }

  private static HttpResponse<byte[]> requestGzip(HttpClient http, int port, String path)
      throws IOException, InterruptedException {
    HttpRequest request =
        HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .header("Accept-Encoding", "gzip")
            .timeout(Duration.ofSeconds(5))
            .GET()
            .build();
    return http.send(request, HttpResponse.BodyHandlers.ofByteArray());
  }

  private static String gunzip(byte[] body) throws IOException {
    try (GZIPInputStream gzip = new GZIPInputStream(new ByteArrayInputStream(body))) {
      return new String(gzip.readAllBytes(), StandardCharsets.UTF_8);
    }
  }
}
