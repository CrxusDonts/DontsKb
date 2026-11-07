package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class TestProcessEnvironmentTest {
  @Test
  void excludesInheritedApplicationConnectionsConfigSourcesAndJavaOverrides() {
    Map<String, String> inherited =
        Map.of(
            "PATH",
            "/test/bin",
            "HOME",
            "/test/home",
            "SPRING_DATASOURCE_URL",
            "jdbc:postgresql://must-never-use/ordinary",
            "SPRING_APPLICATION_JSON",
            "{\"spring.config.import\":\"file:ordinary.yml\"}",
            "SPRING_CONFIG_LOCATION",
            "file:ordinary.yml",
            "JAVA_TOOL_OPTIONS",
            "-Dspring.datasource.url=must-never-use",
            "JDK_JAVA_OPTIONS",
            "-Dspring.config.location=must-never-use",
            "BACKEND_DATABASE_PASSWORD",
            "not-an-integration-credential");
    Map<String, String> safe = TestProcessEnvironment.inheritOsOnly(inherited);
    assertThat(safe)
        .containsExactlyInAnyOrderEntriesOf(Map.of("PATH", "/test/bin", "HOME", "/test/home"));
    assertThat(inherited).containsKey("SPRING_DATASOURCE_URL");
  }
}
