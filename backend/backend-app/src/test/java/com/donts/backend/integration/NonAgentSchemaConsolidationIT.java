package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.application.activity.WorkspaceActivityService;
import com.donts.backend.application.asset.CrossModuleAssetReferenceChecker;
import com.donts.backend.asset.domain.repository.AssetRepository;
import com.donts.backend.capture.domain.repository.CaptureRepository;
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
import com.donts.backend.knowledge.domain.tag.model.Tag;
import com.donts.backend.knowledge.domain.tag.repository.TagRepository;
import com.donts.backend.knowledge.domain.tree.model.NavigationNode;
import com.donts.backend.knowledge.infrastructure.persistence.operation.KnowledgeOperationCleanup;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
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
  @Autowired WorkspaceActivityService workspaceActivity;
  @Autowired CaptureRepository captureRepository;
  @Autowired TagRepository tagRepository;
  @Autowired AssetRepository assetRepository;
  @Autowired CrossModuleAssetReferenceChecker assetReferenceChecker;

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
            WHERE table_schema = 'public'
              AND table_type = 'BASE TABLE'
              AND table_name <> 'flyway_schema_history'
            """,
            String.class);
    assertThat(tables)
        .hasSize(82)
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
            "document_shares",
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

    // V3 纯存储收敛审计：0 外键、0 CHECK、0 用户触发器、0 非扩展用户函数、0 视图（主键与唯一键保留）
    assertThat(
            jdbc.queryForList(
                "SELECT viewname FROM pg_views WHERE schemaname = 'public' ORDER BY viewname",
                String.class))
        .isEmpty();
    assertThat(
            jdbc.queryForObject(
                """
                SELECT count(*)
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND con.contype = 'f'
                """,
                Long.class))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                """
                SELECT count(*)
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND con.contype = 'c'
                """,
                Long.class))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                """
                SELECT count(*)
                FROM pg_trigger t
                JOIN pg_class c ON c.oid = t.tgrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND NOT t.tgisinternal
                """,
                Long.class))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                """
                SELECT count(*)
                FROM pg_proc p
                JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public'
                  AND NOT EXISTS (
                      SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
                  )
                """,
                Long.class))
        .isZero();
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
    // 应用层领域模型拒绝非法枚举值
    assertThatThrownBy(() -> preferences.patch(owner, "neon", null, null))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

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

    // 4. 通过 WorkspaceActivityService 直查基表核验工作区活动统计与未命名文档标题兜底。
    var summary = workspaceActivity.summary(owner, "7d", "UTC");
    assertThat(summary.editedPages()).isEqualTo(4);
    var dayPage = workspaceActivity.day(owner, LocalDate.now(ZoneOffset.UTC), "UTC", 1);
    assertThat(dayPage.items())
        .anySatisfy(
            item -> {
              assertThat(item.kind()).isEqualTo("document");
              assertThat(item.id()).isEqualTo(child.id());
              assertThat(item.title()).isEqualTo("甲的子页-改");
            })
        .anySatisfy(
            item -> {
              assertThat(item.kind()).isEqualTo("document");
              assertThat(item.id()).isEqualTo(unnamed.id());
              assertThat(item.title()).isEqualTo("第一句作为未命名标题。");
            });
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

  @Test
  void v3ApplicationCascadeDeletesAndCrossModuleAssetReferenceProtectionWorkWithoutFks() {
    String owner = createOwner("v3-cascade");
    String sha = "a".repeat(64);
    Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);

    // 1. Capture deleteTrashed 在无外键数据库上同事务清空全部 6 张子表
    String captureId = UUID.randomUUID().toString();
    String capTagId = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO captures(id, owner_id, kind, raw_text, title, revision, trashed_at, created_at, updated_at) VALUES(?, ?, 'note', '待删除收集', '收集标题', 1, now(), now(), now())",
        captureId,
        owner);
    jdbc.update(
        "INSERT INTO capture_assets(owner_id, capture_id, asset_id, \"position\") VALUES(?, ?, ?, 0)",
        owner,
        captureId,
        UUID.randomUUID().toString());
    jdbc.update(
        "INSERT INTO capture_creation_receipts(owner_id, client_operation_id, request_hash, capture_id) VALUES(?, ?, ?, ?)",
        owner,
        UUID.randomUUID().toString(),
        sha,
        captureId);
    jdbc.update(
        "INSERT INTO capture_enrichments(capture_id, owner_id, status) VALUES(?, ?, 'ready')",
        captureId,
        owner);
    jdbc.update(
        "INSERT INTO capture_entries(id, owner_id, capture_id, body, created_at, updated_at) VALUES(?, ?, ?, '追记', now(), now())",
        UUID.randomUUID().toString(),
        owner,
        captureId);
    jdbc.update(
        "INSERT INTO capture_snapshots(capture_id, owner_id, status, origin) VALUES(?, ?, 'ready', 'extension')",
        captureId,
        owner);
    jdbc.update(
        "INSERT INTO capture_tags(id, owner_id, name, created_at) VALUES(?, ?, '待清理标签', now())",
        capTagId,
        owner);
    jdbc.update(
        "INSERT INTO capture_tag_links(owner_id, capture_id, tag_id, origin) VALUES(?, ?, ?, 'user')",
        owner,
        captureId,
        capTagId);

    assertThat(captureRepository.deleteTrashed(owner, captureId)).isTrue();
    for (String table :
        List.of(
            "capture_assets",
            "capture_creation_receipts",
            "capture_enrichments",
            "capture_entries",
            "capture_snapshots",
            "capture_tag_links")) {
      assertThat(
              jdbc.queryForObject(
                  "SELECT count(*) FROM " + table + " WHERE capture_id = ?",
                  Integer.class,
                  captureId))
          .as("子表 %s 应被 deleteTrashed 清空", table)
          .isZero();
    }
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM captures WHERE id = ?", Integer.class, captureId))
        .isZero();

    // 2. KnowledgeTag deleteOwned 在无外键数据库上同步清空 knowledge_document_tags
    Document doc = createDoc(owner, "标签关联文档", "正文", null, null, null);
    String tagId = UUID.randomUUID().toString();
    tagRepository.insert(new Tag(tagId, owner, "架构标签", now));
    tagRepository.replaceDocumentTags(owner, doc.id(), List.of(tagId));
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM knowledge_document_tags WHERE owner_id = ? AND tag_id = ?",
                Integer.class,
                owner,
                tagId))
        .isEqualTo(1);
    tagRepository.deleteOwned(owner, tagId);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM knowledge_tags WHERE owner_id = ? AND id = ?",
                Integer.class,
                owner,
                tagId))
        .isZero();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM knowledge_document_tags WHERE owner_id = ? AND tag_id = ?",
                Integer.class,
                owner,
                tagId))
        .isZero();

    // 3. CrossModuleAssetReferenceChecker 覆盖全部 12 张跨模块引用表，阻止误删被引用附件
    String assetId = UUID.randomUUID().toString();
    jdbc.update(
        "INSERT INTO assets(id, owner_id, object_key, file_name, content_type, size_bytes, sha256, state, created_at) VALUES(?, ?, ?, 'ref.bin', 'application/octet-stream', 16, ?, 'stored', now())",
        assetId,
        owner,
        owner + "/ref.bin",
        sha);

    List<Map.Entry<String, Runnable>> refProbes =
        List.of(
            Map.entry(
                "agent_proposals",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO agent_proposals(id, task_id, owner_id, run_id, goal_revision, call_id, kind, target_id, base_revision, summary, digest, status, asset_id) VALUES(?, 't1', ?, 'r1', 1, ?, 'document_create', ?, 0, 's', ?, 'pending', ?)",
                      id,
                      owner,
                      id,
                      id,
                      sha,
                      assetId);
                  assertAssetBlocked(owner, assetId, "agent_proposals");
                  jdbc.update("DELETE FROM agent_proposals WHERE id = ?", id);
                }),
            Map.entry(
                "agent_skills",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO agent_skills(id, owner_id, name, description, skill_md, source_kind, bundle_asset_id, bundle_sha256, bundle_size) VALUES(?, ?, ?, 'd', '# md', 'upload_zip', ?, ?, 16)",
                      id,
                      owner,
                      "skill-" + id.substring(0, 8),
                      assetId,
                      sha);
                  assertAssetBlocked(owner, assetId, "agent_skills");
                  jdbc.update("DELETE FROM agent_skills WHERE id = ?", id);
                }),
            Map.entry(
                "agent_task_materials",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO agent_task_materials(id, task_id, owner_id, title, revision, sha256, characters, byte_size, asset_id) VALUES(?, 't1', ?, 'm', 1, ?, 1, 16, ?)",
                      id,
                      owner,
                      sha,
                      assetId);
                  assertAssetBlocked(owner, assetId, "agent_task_materials");
                  jdbc.update("DELETE FROM agent_task_materials WHERE id = ?", id);
                }),
            Map.entry(
                "agent_workspace_output_versions",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO agent_workspace_output_versions(output_id, owner_id, version, sandbox_run_id, relative_path, workspace_path, role, file_name, content_type, size, sha256, asset_id, source_kind, created_at, updated_at) VALUES(?, ?, 1, 'sr1', 'a.png', 'a.png', 'output', 'a.png', 'image/png', 16, ?, ?, 'explicit', now(), now())",
                      id,
                      owner,
                      sha,
                      assetId);
                  assertAssetBlocked(owner, assetId, "agent_workspace_output_versions");
                  jdbc.update(
                      "DELETE FROM agent_workspace_output_versions WHERE output_id = ?", id);
                }),
            Map.entry(
                "agent_workspace_outputs",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO agent_workspace_outputs(id, owner_id, conversation_id, task_id, goal_revision, sandbox_run_id, relative_path, workspace_path, role, file_name, content_type, size, sha256, asset_id, source_kind) VALUES(?, ?, 'c1', 't1', 1, 'sr1', 'a.png', 'a.png', 'output', 'a.png', 'image/png', 16, ?, ?, 'explicit')",
                      id,
                      owner,
                      sha,
                      assetId);
                  assertAssetBlocked(owner, assetId, "agent_workspace_outputs");
                  jdbc.update("DELETE FROM agent_workspace_outputs WHERE id = ?", id);
                }),
            Map.entry(
                "capture_assets",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO capture_assets(owner_id, capture_id, asset_id, \"position\") VALUES(?, ?, ?, 0)",
                      owner,
                      id,
                      assetId);
                  assertAssetBlocked(owner, assetId, "capture_assets");
                  jdbc.update("DELETE FROM capture_assets WHERE capture_id = ?", id);
                }),
            Map.entry(
                "capture_snapshots",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO capture_snapshots(capture_id, owner_id, status, origin, cover_asset_id) VALUES(?, ?, 'ready', 'extension', ?)",
                      id,
                      owner,
                      assetId);
                  assertAssetBlocked(owner, assetId, "capture_snapshots");
                  jdbc.update("DELETE FROM capture_snapshots WHERE capture_id = ?", id);
                }),
            Map.entry(
                "knowledge_document_attachments",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO knowledge_document_attachments(owner_id, document_id, asset_id, created_at) VALUES(?, ?, ?, now())",
                      owner,
                      id,
                      assetId);
                  assertAssetBlocked(owner, assetId, "knowledge_document_attachments");
                  jdbc.update(
                      "DELETE FROM knowledge_document_attachments WHERE document_id = ?", id);
                }),
            Map.entry(
                "knowledge_document_content_assets",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO knowledge_document_content_assets(owner_id, document_id, asset_id, \"position\") VALUES(?, ?, ?, 0)",
                      owner,
                      id,
                      assetId);
                  assertAssetBlocked(owner, assetId, "knowledge_document_content_assets");
                  jdbc.update(
                      "DELETE FROM knowledge_document_content_assets WHERE document_id = ?", id);
                }),
            Map.entry(
                "knowledge_document_version_assets",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO knowledge_document_version_assets(owner_id, document_id, revision, asset_id) VALUES(?, ?, 1, ?)",
                      owner,
                      id,
                      assetId);
                  assertAssetBlocked(owner, assetId, "knowledge_document_version_assets");
                  jdbc.update(
                      "DELETE FROM knowledge_document_version_assets WHERE document_id = ?", id);
                }),
            Map.entry(
                "publishing_preview_assets",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO publishing_preview_assets(preview_id, owner_id, asset_id) VALUES(?, ?, ?)",
                      id,
                      owner,
                      assetId);
                  assertAssetBlocked(owner, assetId, "publishing_preview_assets");
                  jdbc.update("DELETE FROM publishing_preview_assets WHERE preview_id = ?", id);
                }),
            Map.entry(
                "publishing_version_assets",
                () -> {
                  String id = UUID.randomUUID().toString();
                  jdbc.update(
                      "INSERT INTO publishing_version_assets(version_id, owner_id, asset_id) VALUES(?, ?, ?)",
                      id,
                      owner,
                      assetId);
                  assertAssetBlocked(owner, assetId, "publishing_version_assets");
                  jdbc.update("DELETE FROM publishing_version_assets WHERE version_id = ?", id);
                }));

    assertThat(refProbes).hasSize(12);
    for (var probe : refProbes) {
      probe.getValue().run();
    }

    // 全部外部引用解除后，允许删除附件元数据
    assertThat(assetReferenceChecker.isReferenced(owner, assetId)).isFalse();
    assertThat(assetRepository.deleteOwnedIfUnreferenced(owner, assetId)).isTrue();
    assertThat(
            jdbc.queryForObject("SELECT count(*) FROM assets WHERE id = ?", Integer.class, assetId))
        .isZero();
  }

  private void assertAssetBlocked(String owner, String assetId, String table) {
    assertThat(assetReferenceChecker.isReferenced(owner, assetId))
        .as("引用表 %s 应触发 isReferenced=true", table)
        .isTrue();
    assertThat(assetRepository.deleteOwnedIfUnreferenced(owner, assetId))
        .as("引用表 %s 应阻止删除附件", table)
        .isFalse();
    assertThat(
            jdbc.queryForObject("SELECT count(*) FROM assets WHERE id = ?", Integer.class, assetId))
        .isEqualTo(1);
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
