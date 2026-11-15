package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import java.sql.*;
import java.util.Objects;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

class EmailUsernameMigrationIT {
  private String required(String name) {
    return Objects.requireNonNull(System.getenv(name), name);
  }

  private String url() {
    String value = required("TEST_DATABASE_URL");
    if (!value.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/rich_content_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit dedicated TEST_DATABASE_URL required");
    }
    return value;
  }

  private Flyway flyway(String target) {
    return Flyway.configure()
        .dataSource(url(), required("TEST_DATABASE_USER"), required("TEST_DATABASE_PASSWORD"))
        .cleanDisabled(true)
        .locations("classpath:db/migration")
        .target(target)
        .load();
  }

  private void insert(Connection connection, String id, String username) throws SQLException {
    try (var statement =
        connection.prepareStatement(
            "INSERT INTO identity_accounts(id,username,password_hash) VALUES(?,?,?)")) {
      statement.setString(1, id);
      statement.setString(2, username);
      statement.setString(3, "test-only-unused-password-hash");
      statement.executeUpdate();
    }
  }

  private String oldAccount(Connection connection) throws SQLException {
    try (var statement = connection.createStatement();
        var rows =
            statement.executeQuery(
                "SELECT to_jsonb(account)::text FROM identity_accounts account WHERE id='retained-owner'")) {
      assertThat(rows.next()).isTrue();
      return rows.getString(1);
    }
  }

  @Test
  void incrementAllowsAtSignWithoutChangingOldAccountOrWeakeningOtherConstraints()
      throws Exception {
    assertThat(flyway("1").migrate().migrationsExecuted).isEqualTo(1);
    try (var connection =
        DriverManager.getConnection(
            url(), required("TEST_DATABASE_USER"), required("TEST_DATABASE_PASSWORD"))) {
      insert(connection, "retained-owner", "retained-owner");
      String original = oldAccount(connection);
      assertThatThrownBy(() -> insert(connection, "before-increment", "owner@example.test"))
          .isInstanceOfSatisfying(
              SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
      var upgraded = flyway("2");
      assertThat(upgraded.migrate().migrationsExecuted).isEqualTo(1);
      upgraded.validate();
      assertThat(upgraded.migrate().migrationsExecuted).isZero();
      assertThat(oldAccount(connection)).isEqualTo(original);
      insert(connection, "email-owner", "owner@example.test");
      assertThatThrownBy(() -> insert(connection, "duplicate-owner", "owner@example.test"))
          .isInstanceOfSatisfying(
              SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23505"));
      for (String username :
          new String[] {"@owner.test", "ab", "a+b@example.test", "Owner@example.test"}) {
        assertThatThrownBy(() -> insert(connection, "invalid-owner", username))
            .isInstanceOfSatisfying(
                SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("23514"));
      }
      assertThatThrownBy(() -> insert(connection, "long-owner", "a".repeat(65)))
          .isInstanceOfSatisfying(
              SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo("22001"));
      assertThat(oldAccount(connection)).isEqualTo(original);
    }
  }
}
