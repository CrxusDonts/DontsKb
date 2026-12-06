package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.identity.application.preferences.PreferencesService;
import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.Theme;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.CommitContentEdit;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.application.contentedit.ContentEditService;
import com.donts.backend.knowledge.application.document.CreateDocumentCommand;
import com.donts.backend.knowledge.application.document.DocumentCreationService;
import com.donts.backend.knowledge.application.document.DocumentService;
import com.donts.backend.knowledge.application.history.HistoryService;
import com.donts.backend.knowledge.application.navigation.NavigationService;
import com.donts.backend.knowledge.application.navigationstate.NavigationStateService;
import com.donts.backend.knowledge.application.trash.TrashService;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.ContentEditResult;
import com.donts.backend.knowledge.domain.document.model.Document;
import com.donts.backend.knowledge.domain.exchange.model.ImportOperation;
import com.donts.backend.knowledge.domain.exchange.repository.ImportRepository;
import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationItem;
import com.donts.backend.knowledge.domain.navigationstate.model.NavigationSnapshot;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.infrastructure.persistence.operation.KnowledgeOperationCleanup;
import com.donts.backend.knowledge.infrastructure.persistence.operation.KnowledgeOperationMapper;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** 在真实 PostgreSQL 17 上验证 Batch 6（V10）非 Agent 模块内表整合、无损数据迁移与清理策略。 */
@Testcontainers
@DirtiesContext
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=false"})
class NonAgentSchemaConsolidationIT {
  @Container
  static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
          DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
              .asCompatibleSubstituteFor("postgres"));

  @Container
  static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine").withExposedPorts(6379);

  @Autowired DataSource dataSource;
  @Autowired JdbcTemplate jdbc;
  @Autowired IdentityApi identity;
  @Autowired PreferencesService preferences;
  @Autowired DocumentCreationService documentCreations;
  @Autowired DocumentService documents;
  @Autowired ContentEditService contentEdits;
  @Autowired NavigationService navigation;
  @Autowired NavigationStateService navigationState;
  @Autowired TrashService trash;
  @Autowired HistoryService history;
  @Autowired ImportRepository imports;
  @Autowired KnowledgeOperationCleanup operationCleanup;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("spring.data.redis.host", REDIS::getHost);
    registry.add("spring.data.redis.port", () -> REDIS.getMappedPort(6379));
    registry.add("spring.data.redis.password", () -> "");
    registry.add(
        "backend.agent.model-settings.master-keys.v1",
        () -> Base64.getEncoder().encodeToString(new byte[32]));
  }

  @Test
  void schemaDropsSixLegacyTablesKeepsProtectedTablesAndViewsStayQueryable() {
    List<String> tables =
        jdbc.queryForList(
            """
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
            """,
            String.class);
    assertThat(tables)
        .doesNotContain(
            "settings_preferences",
            "knowledge_document_navigation_state",
            "knowledge_document_checkpoints",
            "knowledge_document_creations",
            "knowledge_content_edits",
            "exchange_import_operations")
        .contains(
            "identity_accounts",
            "knowledge_document_navigation",
            "knowledge_document_versions",
            "knowledge_operations",
            "asset_ephemeral_expirations");

    List<String> accountColumns = columnsOf("identity_accounts");
    assertThat(accountColumns).contains("preferences");

    List<String> navColumns = columnsOf("knowledge_document_navigation");
    assertThat(navColumns).contains("parent_id", "position", "favorited_at", "visited_at");

    String deferrableConstraint =
        jdbc.queryForObject(
            """
            SELECT pg_get_constraintdef(oid)
            FROM pg_constraint
            WHERE conname = 'knowledge_document_navigation_sibling_position'
              AND conrelid = 'public.knowledge_document_navigation'::regclass
            """,
            String.class);
    assertThat(deferrableConstraint).contains("DEFERRABLE INITIALLY DEFERRED");

    List<String> versionColumns = columnsOf("knowledge_document_versions");
    assertThat(versionColumns).contains("checkpoint_summary", "checkpoint_created_at");

    String createDocUniqueIdx =
        jdbc.queryForObject(
            """
            SELECT indexdef
            FROM pg_indexes
            WHERE schemaname = 'public'
              AND tablename = 'knowledge_operations'
              AND indexname = 'knowledge_operations_document_create_doc_idx'
            """,
            String.class);
    assertThat(createDocUniqueIdx)
        .contains("UNIQUE INDEX")
        .contains("document_id")
        .contains("document_create");

    List<String> views =
        jdbc.queryForList(
            "SELECT viewname FROM pg_views WHERE schemaname = 'public' ORDER BY viewname",
            String.class);
    assertThat(views)
        .containsExactlyInAnyOrder(
            "agent_memory_review_sources",
            "agent_memory_reviews_waiting_for_model",
            "agent_workspace_activity",
            "agent_workspace_model_requests",
            "capture_workspace_activity",
            "knowledge_workspace_activity",
            "knowledge_workspace_unnamed_titles",
            "workspace_object_activity");
    for (String view : views) {
      assertThat(jdbc.queryForObject("SELECT count(*) FROM public." + view, Long.class))
          .isNotNull();
    }
  }

  @Test
  void migrationV10LosslesslyMigratesExistingV4RowsIntoConsolidatedStructures() throws Exception {
    String probeDb = "v10_lossless_probe";
    jdbc.execute("CREATE DATABASE " + probeDb);
    String url = POSTGRES.getJdbcUrl().replace("/" + POSTGRES.getDatabaseName(), "/" + probeDb);

    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .target("4")
        .load()
        .migrate();

    String alice = UUID.randomUUID().toString();
    String bob = UUID.randomUUID().toString();
    String rootDoc = UUID.randomUUID().toString();
    String childDoc = UUID.randomUUID().toString();
    String trashedDoc = UUID.randomUUID().toString();
    String createOp = UUID.randomUUID().toString();
    String editOp = UUID.randomUUID().toString();
    String importUploadingOp = UUID.randomUUID().toString();
    String importCompletedOp = UUID.randomUUID().toString();
    String hash = "a".repeat(64);
    String digest = "b".repeat(64);
    Instant savedAt = Instant.parse("2026-11-01T10:00:00Z");
    Instant checkpointAt = Instant.parse("2026-11-02T11:00:00Z");
    Instant favoritedAt = Instant.parse("2026-11-03T12:00:00Z");
    Instant visitedAt = Instant.parse("2026-11-04T13:00:00Z");
    Instant editCreatedAt = Instant.parse("2026-11-05T14:00:00Z");
    String docContentJson =
        "{\"schemaVersion\":4,\"editor\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"attrs\":{\"blockId\":\"p1\"},\"content\":[{\"type\":\"text\",\"text\":\"迁移正文\"}]}]}}";

    try (Connection conn =
        DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword())) {
      conn.setAutoCommit(false);
      try (Statement st = conn.createStatement()) {
        st.executeUpdate(
            "INSERT INTO identity_accounts(id, username, password_hash) VALUES "
                + "('"
                + alice
                + "', 'v4alice', '$2a$10$aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),"
                + "('"
                + bob
                + "', 'v4bob', '$2a$10$bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')");
        st.executeUpdate(
            "INSERT INTO settings_preferences(owner_id, theme, document_font, document_width) VALUES ('"
                + alice
                + "', 'dark', 'serif', 'wide')");
        st.executeUpdate(
            "INSERT INTO knowledge_documents(id, owner_id, title, content, search_text, revision, created_at, updated_at, trashed_at) VALUES "
                + "('"
                + rootDoc
                + "','"
                + alice
                + "','根页面','"
                + docContentJson
                + "'::jsonb,'迁移正文',1,'"
                + savedAt
                + "','"
                + savedAt
                + "',NULL),"
                + "('"
                + childDoc
                + "','"
                + alice
                + "','子页面','"
                + docContentJson
                + "'::jsonb,'迁移正文',1,'"
                + savedAt
                + "','"
                + savedAt
                + "',NULL),"
                + "('"
                + trashedDoc
                + "','"
                + alice
                + "','已删除页面','"
                + docContentJson
                + "'::jsonb,'迁移正文',1,'"
                + savedAt
                + "','"
                + savedAt
                + "','"
                + visitedAt
                + "')");
        st.executeUpdate(
            "INSERT INTO knowledge_document_versions(document_id, owner_id, revision, title, content, saved_at) VALUES "
                + "('"
                + rootDoc
                + "','"
                + alice
                + "',1,'根页面','"
                + docContentJson
                + "'::jsonb,'"
                + savedAt
                + "')");
        st.executeUpdate(
            "INSERT INTO knowledge_document_checkpoints(owner_id, document_id, revision, summary, created_at) VALUES "
                + "('"
                + alice
                + "','"
                + rootDoc
                + "',1,'历史里程碑','"
                + checkpointAt
                + "')");
        st.executeUpdate(
            "INSERT INTO knowledge_document_navigation(document_id, owner_id, parent_id, \"position\") VALUES "
                + "('"
                + rootDoc
                + "','"
                + alice
                + "',NULL,0),"
                + "('"
                + childDoc
                + "','"
                + alice
                + "','"
                + rootDoc
                + "',0)");
        st.executeUpdate(
            "INSERT INTO knowledge_document_navigation_state(owner_id, document_id, favorited_at, visited_at) VALUES "
                + "('"
                + alice
                + "','"
                + childDoc
                + "','"
                + favoritedAt
                + "','"
                + visitedAt
                + "'),"
                + "('"
                + alice
                + "','"
                + trashedDoc
                + "','"
                + favoritedAt
                + "','"
                + visitedAt
                + "')");
        st.executeUpdate(
            "INSERT INTO knowledge_document_creations(owner_id, operation_id, request_hash, document_id, receipt_json) VALUES "
                + "('"
                + alice
                + "','"
                + createOp
                + "','"
                + hash
                + "','"
                + rootDoc
                + "','{\"id\":\""
                + rootDoc
                + "\",\"title\":\"根页面\"}'::jsonb)");
        st.executeUpdate(
            "INSERT INTO knowledge_content_edits(owner_id, document_id, operation_id, request_hash, digest, result_json, created_at) VALUES "
                + "('"
                + alice
                + "','"
                + rootDoc
                + "','"
                + editOp
                + "','"
                + hash
                + "','"
                + digest
                + "','{\"revision\":2}'::jsonb,'"
                + editCreatedAt
                + "')");
        st.executeUpdate(
            "INSERT INTO exchange_import_operations(owner_id, operation_id, payload) VALUES "
                + "('"
                + alice
                + "','"
                + importUploadingOp
                + "','{\"state\":\"uploading\",\"digest\":\""
                + digest
                + "\"}'::jsonb),"
                + "('"
                + alice
                + "','"
                + importCompletedOp
                + "','{\"state\":\"completed\",\"digest\":\""
                + digest
                + "\"}'::jsonb)");
      }
      conn.commit();
    }

    Flyway.configure()
        .dataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword())
        .locations("classpath:db/migration")
        .load()
        .migrate();

    try (Connection conn =
        DriverManager.getConnection(url, POSTGRES.getUsername(), POSTGRES.getPassword())) {
      try (PreparedStatement ps =
          conn.prepareStatement(
              "SELECT preferences->>'theme', preferences->>'documentFont', preferences->>'documentWidth' FROM identity_accounts WHERE id = ?")) {
        ps.setString(1, alice);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo("dark");
          assertThat(rs.getString(2)).isEqualTo("serif");
          assertThat(rs.getString(3)).isEqualTo("wide");
        }
      }
      try (PreparedStatement ps =
          conn.prepareStatement("SELECT preferences::text FROM identity_accounts WHERE id = ?")) {
        ps.setString(1, bob);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo("{}");
        }
      }
      try (PreparedStatement ps =
          conn.prepareStatement(
              "SELECT parent_id, \"position\", favorited_at, visited_at FROM knowledge_document_navigation WHERE owner_id = ? AND document_id = ?")) {
        ps.setString(1, alice);
        ps.setString(2, childDoc);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo(rootDoc);
          assertThat(rs.getObject(2, Integer.class)).isZero();
          assertThat(rs.getTimestamp(3).toInstant()).isEqualTo(favoritedAt);
          assertThat(rs.getTimestamp(4).toInstant()).isEqualTo(visitedAt);
        }
        ps.setString(2, trashedDoc);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isNull();
          assertThat(rs.getObject(2, Integer.class)).isNull();
          assertThat(rs.getTimestamp(3).toInstant()).isEqualTo(favoritedAt);
          assertThat(rs.getTimestamp(4).toInstant()).isEqualTo(visitedAt);
        }
      }
      try (PreparedStatement ps =
          conn.prepareStatement(
              "SELECT checkpoint_summary, checkpoint_created_at FROM knowledge_document_versions WHERE document_id = ? AND revision = 1")) {
        ps.setString(1, rootDoc);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo("历史里程碑");
          assertThat(rs.getTimestamp(2).toInstant()).isEqualTo(checkpointAt);
        }
      }
      try (PreparedStatement ps =
          conn.prepareStatement(
              "SELECT scope, scope_key, request_hash, digest, document_id, created_at FROM knowledge_operations WHERE owner_id = ? AND operation_id = ?")) {
        ps.setString(1, alice);
        ps.setString(2, createOp);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo(KnowledgeOperationMapper.SCOPE_DOCUMENT_CREATE);
          assertThat(rs.getString(2)).isEmpty();
          assertThat(rs.getString(3)).isEqualTo(hash);
          assertThat(rs.getString(4)).isNull();
          assertThat(rs.getString(5)).isEqualTo(rootDoc);
          assertThat(rs.getTimestamp(6)).isNotNull();
        }
        ps.setString(2, editOp);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo(KnowledgeOperationMapper.SCOPE_CONTENT_EDIT);
          assertThat(rs.getString(2)).isEqualTo(rootDoc);
          assertThat(rs.getString(3)).isEqualTo(hash);
          assertThat(rs.getString(4)).isEqualTo(digest);
          assertThat(rs.getString(5)).isEqualTo(rootDoc);
          assertThat(rs.getTimestamp(6).toInstant()).isEqualTo(editCreatedAt);
        }
        ps.setString(2, importUploadingOp);
        try (ResultSet rs = ps.executeQuery()) {
          assertThat(rs.next()).isTrue();
          assertThat(rs.getString(1)).isEqualTo(KnowledgeOperationMapper.SCOPE_EXCHANGE_IMPORT);
          assertThat(rs.getString(2)).isEmpty();
          assertThat(rs.getString(5)).isNull();
          assertThat(rs.getTimestamp(6)).isNotNull();
        }
      }
    }
  }

  @Test
  void preferencesNavigationDeferrableReorderTrashRestoreAndCheckpointsWorkEndToEnd()
      throws Exception {
    String owner = createOwner("v10-nav");

    // 1. 账号偏好默认只读不落库，局部更新原子合并，DB 约束拦截非法值。
    assertThat(
            jdbc.queryForObject(
                "SELECT preferences::text FROM identity_accounts WHERE id = ?",
                String.class,
                owner))
        .isEqualTo("{}");
    assertThat(preferences.get(owner)).isEqualTo(Preferences.defaults());
    assertThat(
            jdbc.queryForObject(
                "SELECT preferences::text FROM identity_accounts WHERE id = ?",
                String.class,
                owner))
        .isEqualTo("{}");
    Preferences patched = preferences.patch(owner, "dark", null, "wide");
    assertThat(patched)
        .isEqualTo(new Preferences(Theme.DARK, DocumentFont.SANS, DocumentWidth.WIDE));
    Preferences merged = preferences.patch(owner, null, "serif", null);
    assertThat(merged)
        .isEqualTo(new Preferences(Theme.DARK, DocumentFont.SERIF, DocumentWidth.WIDE));
    assertThatThrownBy(
            () ->
                jdbc.update(
                    "UPDATE identity_accounts SET preferences = '{\"theme\":\"neon\"}'::jsonb WHERE id = ?",
                    owner))
        .isInstanceOf(DataIntegrityViolationException.class);

    // 2. 导航树 DEFERRABLE 同级互换、收藏/访问、多文档回收与恢复均保持 100% 语义等价。
    Document docA = createDoc(owner, "根页甲", "甲正文", null, null, null);
    Document docB = createDoc(owner, "根页乙", "乙正文", null, null, null);
    Document child = createDoc(owner, "甲的子页", "子页正文", null, docA.id(), 0);
    Document unnamed = createDoc(owner, "", "第一句作为未命名标题。第二句忽略。", null, null, null);

    // 同事务互换根顺序，直接验证 DEFERRABLE INITIALLY DEFERRED 唯一约束。
    List<NavigationNode> reordered = navigation.move(owner, docB.id(), null, 0);
    assertThat(reordered.stream().filter(n -> n.parentId() == null).map(NavigationNode::id))
        .containsExactly(docB.id(), docA.id(), unnamed.id());

    // 事务提交时仍强制拦截重复根位置。
    try (Connection conn = dataSource.getConnection()) {
      conn.setAutoCommit(false);
      try (PreparedStatement ps =
          conn.prepareStatement(
              "UPDATE knowledge_document_navigation SET \"position\" = 0 WHERE owner_id = ? AND document_id = ?")) {
        ps.setString(1, owner);
        ps.setString(2, docA.id());
        ps.executeUpdate();
      }
      assertThatThrownBy(conn::commit).isInstanceOf(Exception.class);
      conn.rollback();
    }

    // 收藏并访问 docA、docB 与 child，然后同时回收 docA（拆离 child）与 docB，验证多个未定位行不冲突。
    navigationState.favorite(owner, docA.id(), true);
    Instant visitedA = navigationState.visit(owner, docA.id());
    navigationState.favorite(owner, docB.id(), true);
    Instant visitedB = navigationState.visit(owner, docB.id());
    navigationState.favorite(owner, child.id(), true);
    Instant visitedChild = navigationState.visit(owner, child.id());

    trash.trash(owner, docA.id(), 1L);
    trash.trash(owner, docB.id(), 1L);

    NavigationSnapshot whileTrashed = navigationState.list(owner);
    assertThat(whileTrashed.favorites().stream().map(NavigationItem::id))
        .containsExactly(child.id());
    assertThat(whileTrashed.favorites().getFirst().parentId()).isNull();
    assertThat(whileTrashed.favorites().getFirst().visitedAt()).isEqualTo(visitedChild);

    // 恢复两篇文档后，收藏与访问时刻完整复现且均为根节点。
    trash.restore(owner, docA.id(), 2L);
    trash.restore(owner, docB.id(), 2L);
    NavigationSnapshot restored = navigationState.list(owner);
    assertThat(restored.favorites().stream().map(NavigationItem::id))
        .containsExactlyInAnyOrder(docA.id(), docB.id(), child.id());
    assertThat(
            restored.favorites().stream()
                .filter(item -> item.id().equals(docA.id()))
                .findFirst()
                .orElseThrow()
                .visitedAt())
        .isEqualTo(visitedA);
    assertThat(
            restored.favorites().stream()
                .filter(item -> item.id().equals(docB.id()))
                .findFirst()
                .orElseThrow()
                .visitedAt())
        .isEqualTo(visitedB);

    // 3. 检查点并入 knowledge_document_versions，首写不可覆盖且历史分页正常。
    HistoryEntry firstMark = history.checkpoint(owner, child.id(), 1L, "首版里程碑");
    assertThat(firstMark.summary()).isEqualTo("首版里程碑");
    assertThat(firstMark.checkpointedAt()).isNotNull();
    HistoryEntry secondMark = history.checkpoint(owner, child.id(), 1L, "不应覆盖");
    assertThat(secondMark.summary()).isEqualTo("首版里程碑");
    assertThat(secondMark.checkpointedAt()).isEqualTo(firstMark.checkpointedAt());

    documents.save(owner, child.id(), 1L, "甲的子页-改", docContent("更新后正文"));
    List<HistoryEntry> page = history.page(owner, child.id(), 10, null).items();
    assertThat(page).hasSize(2);
    assertThat(page.get(0).revision()).isEqualTo(2L);
    assertThat(page.get(0).checkpointedAt()).isNull();
    assertThat(page.get(0).summary()).isNull();
    assertThat(page.get(1).revision()).isEqualTo(1L);
    assertThat(page.get(1).summary()).isEqualTo("首版里程碑");

    // 4. 知识库工作区视图与全工作区视图准确可读。
    Integer activityCount =
        jdbc.queryForObject(
            "SELECT count(*) FROM public.knowledge_workspace_activity WHERE owner_id = ? AND id = ?",
            Integer.class,
            owner,
            child.id());
    assertThat(activityCount).isEqualTo(2);
    String unnamedTitle =
        jdbc.queryForObject(
            "SELECT title FROM public.knowledge_workspace_unnamed_titles WHERE owner_id = ? AND id = ?",
            String.class,
            owner,
            unnamed.id());
    assertThat(unnamedTitle).isEqualTo("第一句作为未命名标题。");
    Integer unifiedCount =
        jdbc.queryForObject(
            "SELECT count(*) FROM public.workspace_object_activity WHERE owner_id = ? AND kind = 'document' AND id = ?",
            Integer.class,
            owner,
            child.id());
    assertThat(unifiedCount).isEqualTo(2);
  }

  @Test
  void knowledgeOperationsSupportAllThreeScopesUniqueCreateDocAndPruneSkippingUploading() {
    String owner = createOwner("v10-ops");

    // 1. document_create 作用域幂等、冲突检测与部分唯一索引 UNIQUE(document_id)
    String createOpId = UUID.randomUUID().toString();
    Document created = createDoc(owner, "幂等新建", "初始正文", createOpId, null, null);
    Document replayed = createDoc(owner, "幂等新建", "初始正文", createOpId, null, null);
    assertThat(replayed.id()).isEqualTo(created.id());
    assertThatThrownBy(() -> createDoc(owner, "冲突标题", "初始正文", createOpId, null, null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.OPERATION_CONFLICT));
    assertThatThrownBy(
            () ->
                jdbc.update(
                    """
                    INSERT INTO knowledge_operations(
                      owner_id, scope, scope_key, operation_id, request_hash, document_id, receipt
                    ) VALUES (?, 'document_create', '', ?, ?, ?, '{}'::jsonb)
                    """,
                    owner,
                    UUID.randomUUID().toString(),
                    "c".repeat(64),
                    created.id()))
        .isInstanceOf(DataIntegrityViolationException.class);

    // 2. content_edit 作用域幂等与冲突检测
    String editOpId = UUID.randomUUID().toString();
    ContentEditPlan plan =
        new ContentEditPlan(
            editOpId, 1L, null, List.of(new ContentEditOperation.Text("p-1", "初始", "已改", null)));
    ContentEditPreview preview = contentEdits.preview(owner, created.id(), plan);
    CommitContentEdit commit = new CommitContentEdit(plan, preview.digest());
    ContentEditResult firstEdit = contentEdits.commit(owner, created.id(), commit);
    assertThat(firstEdit.replayed()).isFalse();
    assertThat(firstEdit.revision()).isEqualTo(2L);
    ContentEditResult replayedEdit = contentEdits.commit(owner, created.id(), commit);
    assertThat(replayedEdit.replayed()).isTrue();
    assertThat(replayedEdit.revision()).isEqualTo(2L);

    // 3. exchange_import 作用域：uploading / completed / failed
    Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
    String uploadingOpId = UUID.randomUUID().toString();
    String completedOpId = UUID.randomUUID().toString();
    String failedOpId = UUID.randomUUID().toString();
    String freshImportOpId = UUID.randomUUID().toString();

    imports.insert(owner, ImportOperation.start(uploadingOpId, "1".repeat(64), List.of(), now));
    ImportOperation.ImportedDocument importedDoc =
        new ImportOperation.ImportedDocument(created.id(), "imported.md", "幂等新建");
    ImportOperation completedOp =
        ImportOperation.start(completedOpId, "2".repeat(64), List.of(), now)
            .complete(List.of(), List.of(importedDoc));
    imports.insert(owner, completedOp);
    ImportOperation failedOp =
        ImportOperation.start(failedOpId, "3".repeat(64), List.of(), now).fail(List.of());
    imports.insert(owner, failedOp);
    ImportOperation freshImport =
        ImportOperation.start(freshImportOpId, "4".repeat(64), List.of(), now)
            .complete(List.of(), List.of(importedDoc));
    imports.insert(owner, freshImport);
    assertThat(imports.find(owner, uploadingOpId)).isPresent();
    assertThat(imports.find(owner, completedOpId)).isPresent();

    // 额外保留一条近期 document_create 与 content_edit 记录，确认 30 天内不被误删。
    String freshCreateOpId = UUID.randomUUID().toString();
    Document freshDoc = createDoc(owner, "近期新建", "近期正文", freshCreateOpId, null, null);
    String freshEditOpId = UUID.randomUUID().toString();
    ContentEditPlan freshPlan =
        new ContentEditPlan(
            freshEditOpId,
            1L,
            null,
            List.of(new ContentEditOperation.Text("p-1", "近期", "最新", null)));
    ContentEditPreview freshPreview = contentEdits.preview(owner, freshDoc.id(), freshPlan);
    contentEdits.commit(
        owner, freshDoc.id(), new CommitContentEdit(freshPlan, freshPreview.digest()));

    // 将 5 条记录回拨到 35 天前，触发 pruneExpired()，验证仅跳过 uploading 与未过期记录。
    Timestamp expiredAt = Timestamp.from(Instant.now().minus(35, ChronoUnit.DAYS));
    jdbc.update(
        "UPDATE knowledge_operations SET created_at = ? WHERE owner_id = ? AND operation_id IN (?, ?, ?, ?, ?)",
        expiredAt,
        owner,
        createOpId,
        editOpId,
        uploadingOpId,
        completedOpId,
        failedOpId);

    int deleted = operationCleanup.pruneExpired();
    assertThat(deleted).isEqualTo(4);

    List<String> remaining =
        jdbc.queryForList(
            "SELECT operation_id FROM knowledge_operations WHERE owner_id = ?",
            String.class,
            owner);
    assertThat(remaining)
        .containsExactlyInAnyOrder(uploadingOpId, freshImportOpId, freshCreateOpId, freshEditOpId);
  }

  private String createOwner(String prefix) {
    return identity
        .initialize(
            prefix + "-" + UUID.randomUUID().toString().substring(0, 10),
            "isolated-v10-password-2026")
        .id();
  }

  private Document createDoc(
      String owner,
      String title,
      String text,
      String operationId,
      String parentId,
      Integer position) {
    CreateDocumentCommand command =
        new CreateDocumentCommand(title, docContent(text), operationId, parentId, position);
    return documentCreations.create(owner, command);
  }

  private static DocumentContent docContent(String text) {
    EditorNode leaf = TiptapNodes.node("text", null, text, null, null);
    EditorNode paragraph =
        TiptapNodes.node("paragraph", Map.of("blockId", "p-1"), null, List.of(leaf), null);
    return new DocumentContent(4, TiptapNodes.node("doc", null, null, List.of(paragraph), null));
  }

  private List<String> columnsOf(String tableName) {
    return jdbc.queryForList(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ?
        """,
        String.class,
        tableName);
  }
}
