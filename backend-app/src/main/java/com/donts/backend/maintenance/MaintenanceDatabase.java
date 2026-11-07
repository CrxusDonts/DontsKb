package com.donts.backend.maintenance;

import com.donts.backend.maintenance.archive.model.ExpectedBackupObject;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/** 显式维护连接上的只读前置检查；不创建表、不迁移、不关闭其他会话。 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class MaintenanceDatabase {
  static Map<String, ExpectedBackupObject> inspect(Map<String, String> environment, boolean empty)
      throws SQLException {
    String url = required(environment, "BACKEND_DATABASE_URL");
    if (!url.startsWith("jdbc:postgresql://") || url.contains("@") || url.contains("password="))
      throw new IllegalStateException("invalid_database_configuration");
    Properties credentials = new Properties();
    credentials.setProperty("user", required(environment, "BACKEND_DATABASE_USER"));
    credentials.setProperty("password", required(environment, "BACKEND_DATABASE_PASSWORD"));
    credentials.setProperty("ApplicationName", "donts-maintenance");
    credentials.setProperty("connectTimeout", "10");
    credentials.setProperty("socketTimeout", "30");
    try (Connection connection = DriverManager.getConnection(url, credentials)) {
      connection.setReadOnly(true);
      // 这是停写声明之外的额外护栏，不将一次连接快照声称为在线一致性锁。
      try (PreparedStatement query =
              connection.prepareStatement(
                  "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid"
                      + " <> pg_backend_pid() AND backend_type = 'client backend'");
          ResultSet result = query.executeQuery()) {
        result.next();
        if (result.getLong(1) != 0) throw new IllegalStateException("database_has_other_clients");
      }
      if (empty) {
        String sql =
            "SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace"
                + " WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' UNION"
                + " ALL SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE"
                + " left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' UNION ALL"
                + " SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE"
                + " left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' UNION ALL"
                + " SELECT 1 FROM pg_largeobject_metadata UNION ALL SELECT 1 FROM pg_namespace n"
                + " WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname NOT IN ('information_schema',"
                + " 'public'))";
        try (PreparedStatement query = connection.prepareStatement(sql);
            ResultSet result = query.executeQuery()) {
          result.next();
          if (result.getBoolean(1)) throw new IllegalStateException("target_database_not_empty");
        }
        return Map.of();
      }
      try (PreparedStatement query =
              connection.prepareStatement(
                  "SELECT to_regclass('public.identity_accounts') IS NOT NULL AND"
                      + " to_regclass('public.knowledge_documents') IS NOT NULL AND"
                      + " to_regclass('public.assets') IS NOT NULL AND"
                      + " to_regclass('public.flyway_schema_history') IS NOT NULL");
          ResultSet result = query.executeQuery()) {
        result.next();
        if (!result.getBoolean(1))
          throw new IllegalStateException("source_not_initialized_backend");
      }
      Map<String, ExpectedBackupObject> metadata = new LinkedHashMap<>();
      try (PreparedStatement query =
              connection.prepareStatement(
                  "SELECT object_key, size_bytes, sha256 FROM assets ORDER BY object_key");
          ResultSet result = query.executeQuery()) {
        while (result.next())
          metadata.put(
              result.getString(1),
              new ExpectedBackupObject(result.getLong(2), result.getString(3)));
      }
      return Map.copyOf(metadata);
    }
  }

  static String required(Map<String, String> environment, String key) {
    String value = environment.get(key);
    if (value == null || value.isEmpty())
      throw new IllegalStateException("missing_explicit_configuration");
    return value;
  }
}
