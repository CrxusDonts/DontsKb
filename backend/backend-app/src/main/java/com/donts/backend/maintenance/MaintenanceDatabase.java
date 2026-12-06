package com.donts.backend.maintenance;

import com.donts.backend.maintenance.archive.model.ExpectedBackupObject;
import java.sql.*;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 显式维护连接上的只读前置检查；不创建表、不迁移、不关闭其他会话。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class MaintenanceDatabase {
  /**
   * 维护工具允许的 PostgreSQL JDBC URL 协议前缀。
   */
  private static final String JDBC_POSTGRESQL_PREFIX = "jdbc:postgresql://";

  /**
   * 显式数据库连接串环境变量名。
   */
  private static final String DATABASE_URL_ENV = "BACKEND_DATABASE_URL";

  /**
   * 显式数据库用户名环境变量名。
   */
  private static final String DATABASE_USER_ENV = "BACKEND_DATABASE_USER";

  /**
   * 显式数据库密码环境变量名。
   */
  private static final String DATABASE_PASSWORD_ENV = "BACKEND_DATABASE_PASSWORD";

  /**
   * JDBC 连接属性中的 PostgreSQL 客户端应用名，便于在数据库活动视图识别维护会话。
   */
  private static final String MAINTENANCE_APPLICATION_NAME = "donts-maintenance";

  /**
   * 只读连接超时秒数。
   */
  private static final String CONNECT_TIMEOUT_SECONDS = "10";

  /**
   * 只读查询读取超时秒数。
   */
  private static final String SOCKET_TIMEOUT_SECONDS = "30";

  static Map<String, ExpectedBackupObject> inspect(Map<String, String> environment, boolean empty)
      throws SQLException {
    String url = required(environment, DATABASE_URL_ENV);
    if (!url.startsWith(JDBC_POSTGRESQL_PREFIX) || url.contains("@") || url.contains("password=")) {
      throw MaintenanceFailureCode.INVALID_DATABASE_CONFIGURATION.exception();
    }
    Properties credentials = new Properties();
    credentials.setProperty("user", required(environment, DATABASE_USER_ENV));
    credentials.setProperty("password", required(environment, DATABASE_PASSWORD_ENV));
    credentials.setProperty("ApplicationName", MAINTENANCE_APPLICATION_NAME);
    credentials.setProperty("connectTimeout", CONNECT_TIMEOUT_SECONDS);
    credentials.setProperty("socketTimeout", SOCKET_TIMEOUT_SECONDS);
    try (Connection connection = DriverManager.getConnection(url, credentials)) {
      connection.setReadOnly(true);
      // 这是停写声明之外的额外护栏，不将一次连接快照声称为在线一致性锁。
      try (PreparedStatement query =
              connection.prepareStatement(
                  "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid"
                      + " <> pg_backend_pid() AND backend_type = 'client backend'");
          ResultSet result = query.executeQuery()) {
        result.next();
        if (result.getLong(1) != 0) {
          throw MaintenanceFailureCode.DATABASE_HAS_OTHER_CLIENTS.exception();
        }
      }
      if (empty) {
        String sql =
            "SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace"
                + " WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema' AND NOT"
                + " EXISTS (SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid"
                + " WHERE d.objid = c.oid AND d.deptype = 'e' AND e.extname IN ('vector',"
                + " 'pg_trgm')) UNION ALL SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid ="
                + " p.pronamespace WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <>"
                + " 'information_schema' AND NOT EXISTS (SELECT 1 FROM pg_depend d JOIN pg_extension"
                + " e ON e.oid = d.refobjid WHERE d.objid = p.oid AND d.deptype = 'e' AND e.extname"
                + " IN ('vector', 'pg_trgm')) UNION ALL SELECT 1 FROM pg_type t JOIN pg_namespace n"
                + " ON n.oid = t.typnamespace WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <>"
                + " 'information_schema' AND NOT EXISTS (SELECT 1 FROM pg_depend d JOIN pg_extension"
                + " e ON e.oid = d.refobjid WHERE d.deptype = 'e' AND e.extname IN ('vector',"
                + " 'pg_trgm') AND (d.objid = t.oid OR (t.typelem <> 0 AND d.objid = t.typelem)))"
                + " UNION ALL SELECT 1 FROM pg_largeobject_metadata UNION ALL SELECT 1 FROM"
                + " pg_namespace n WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname NOT IN"
                + " ('information_schema', 'public'))";
        try (PreparedStatement query = connection.prepareStatement(sql);
            ResultSet result = query.executeQuery()) {
          result.next();
          if (result.getBoolean(1)) {
            throw MaintenanceFailureCode.TARGET_DATABASE_NOT_EMPTY.exception();
          }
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
        if (!result.getBoolean(1)) {
          throw MaintenanceFailureCode.SOURCE_NOT_INITIALIZED_BACKEND.exception();
        }
      }
      Map<String, ExpectedBackupObject> metadata = new LinkedHashMap<>();
      try (PreparedStatement query =
              connection.prepareStatement(
                  "SELECT object_key, size_bytes, sha256 FROM assets ORDER BY object_key");
          ResultSet result = query.executeQuery()) {
        while (result.next()) {
          metadata.put(
              result.getString(1),
              new ExpectedBackupObject(result.getLong(2), result.getString(3)));
        }
      }
      return Map.copyOf(metadata);
    }
  }

  static String required(Map<String, String> environment, String key) {
    String value = environment.get(key);
    if (value == null || value.isEmpty()) {
      throw MaintenanceFailureCode.MISSING_EXPLICIT_CONFIGURATION.exception();
    }
    return value;
  }
}
