package com.donts.backend.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.apache.coyote.AbstractProtocol;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.tomcat.TomcatWebServer;
import org.springframework.boot.tomcat.autoconfigure.servlet.TomcatServletWebServerAutoConfiguration;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.context.servlet.AnnotationConfigServletWebApplicationContext;

class VirtualThreadsConfigurationTest {
  @Test
  void applicationDefaultsServeRealHttpRequestsOnVirtualThreads() {
    new WebApplicationContextRunner(AnnotationConfigServletWebApplicationContext::new)
        .withInitializer(new ConfigDataApplicationContextInitializer())
        .withPropertyValues("server.port=0", "server.address=127.0.0.1")
        .withConfiguration(AutoConfigurations.of(TomcatServletWebServerAutoConfiguration.class))
        .run(
            context -> {
              assertThat(context).hasNotFailed();
              TomcatServletWebServerFactory factory =
                  context.getBean(TomcatServletWebServerFactory.class);
              TomcatWebServer server =
                  (TomcatWebServer)
                      factory.getWebServer(
                          servletContext ->
                              servletContext
                                  .addServlet(
                                      "thread-probe",
                                      new HttpServlet() {
                                        @Override
                                        protected void doGet(
                                            HttpServletRequest request,
                                            HttpServletResponse response)
                                            throws IOException {
                                          response
                                              .getWriter()
                                              .write(
                                                  Boolean.toString(
                                                      Thread.currentThread().isVirtual()));
                                        }
                                      })
                                  .addMapping("/thread-probe"));
              try {
                server.start();
                AbstractProtocol<?> protocol =
                    (AbstractProtocol<?>) server.getTomcat().getConnector().getProtocolHandler();
                assertThat(protocol.getMaxConnections()).isEqualTo(200);
                assertThat(protocol.getAcceptCount()).isEqualTo(100);
                try (HttpClient http =
                    HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build()) {
                  HttpResponse<String> response =
                      http.send(
                          HttpRequest.newBuilder(
                                  URI.create(
                                      "http://127.0.0.1:" + server.getPort() + "/thread-probe"))
                              .timeout(Duration.ofSeconds(5))
                              .GET()
                              .build(),
                          HttpResponse.BodyHandlers.ofString());
                  assertThat(response.statusCode()).isEqualTo(200);
                  assertThat(response.body()).isEqualTo("true");
                }
              } finally {
                server.stop();
                server.destroy();
              }
            });
  }
}
