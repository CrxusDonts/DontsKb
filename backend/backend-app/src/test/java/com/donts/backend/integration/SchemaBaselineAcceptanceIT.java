package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.nio.file.*;
import java.sql.*;
import java.util.Objects;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SchemaBaselineAcceptanceIT {
  @TempDir Path increments;

  private String required(String name) {
    return Objects.requireNonNull(System.getenv(name), name);
  }

  private String url() {
    String value = required("TEST_DATABASE_URL");
    if (!value.matches(
        "jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/(?:schema_baseline_test_[a-f0-9]+_contract|rich_content_test_[a-f0-9]+)")) {
      throw new IllegalStateException("Explicit dedicated TEST_DATABASE_URL required");
    }
    return value;
  }

  private FluentConfiguration flyway(String... locations) {
    return Flyway.configure()
        .dataSource(url(), required("TEST_DATABASE_USER"), required("TEST_DATABASE_PASSWORD"))
        .cleanDisabled(true)
        .locations(locations);
  }

  @Test
  void freshBaselineIsIdempotentAndAcceptsTheNextIncrement() throws Exception {
    var baseline = flyway("classpath:db/migration").load();
    var pending = baseline.info().pending();
    assertThat(pending).isNotEmpty();
    var lastVersion = pending[pending.length - 1].getVersion().getVersion();
    assertThat(baseline.migrate().migrationsExecuted).isEqualTo(pending.length);
    assertThat(baseline.info().current().getVersion().getVersion()).isEqualTo(lastVersion);
    baseline.validate();
    assertThat(baseline.migrate().migrationsExecuted).isZero();
    try (var connection =
            DriverManager.getConnection(
                url(), required("TEST_DATABASE_USER"), required("TEST_DATABASE_PASSWORD"));
        var sql = connection.createStatement();
        var rows = sql.executeQuery("SELECT count(*) FROM agent_tool_service_settings")) {
      assertThat(rows.next()).isTrue();
      assertThat(rows.getLong(1)).isZero();
    }
    var nextVersion = Integer.parseInt(lastVersion) + 1;
    Files.writeString(
        increments.resolve("V" + nextVersion + "__acceptance_increment.sql"),
        "CREATE TABLE baseline_increment_probe(id integer PRIMARY KEY);\n");
    var upgraded = flyway("classpath:db/migration", "filesystem:" + increments).load();
    assertThat(upgraded.migrate().migrationsExecuted).isEqualTo(1);
    assertThat(upgraded.info().current().getVersion().getVersion())
        .isEqualTo(Integer.toString(nextVersion));
    upgraded.validate();
    assertThat(upgraded.migrate().migrationsExecuted).isZero();
  }

  @Test
  void nonemptySchemaWithoutFlywayHistoryIsRefusedWithoutChangingItsData() throws Exception {
    String schema = "unmanaged_baseline_probe";
    try (var connection =
            DriverManager.getConnection(
                url(), required("TEST_DATABASE_USER"), required("TEST_DATABASE_PASSWORD"));
        var sql = connection.createStatement()) {
      sql.execute("CREATE SCHEMA " + schema);
      sql.execute("CREATE TABLE " + schema + ".retained(id integer PRIMARY KEY)");
      sql.execute("INSERT INTO " + schema + ".retained VALUES(7)");
      var unmanaged =
          Flyway.configure()
              .dataSource(url(), required("TEST_DATABASE_USER"), required("TEST_DATABASE_PASSWORD"))
              .schemas(schema)
              .defaultSchema(schema)
              .cleanDisabled(true)
              .locations("classpath:db/migration")
              .load();
      assertThatThrownBy(unmanaged::migrate)
          .isInstanceOf(FlywayException.class)
          .hasMessageContaining("non-empty schema");
      try (var rows = sql.executeQuery("SELECT id FROM " + schema + ".retained")) {
        assertThat(rows.next()).isTrue();
        assertThat(rows.getInt(1)).isEqualTo(7);
        assertThat(rows.next()).isFalse();
      }
    }
  }
}
