package com.donts.backend.agent.skill;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.BuiltInSkillCatalog;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlCandidate;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.application.skill.dto.CreateAgentSkillCommand;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.skill.UserSkillRepository;
import com.donts.backend.agent.infrastructure.persistence.skill.AgentSkillMapper;
import com.donts.backend.agent.infrastructure.persistence.skill.AgentSkillRow;
import com.donts.backend.agent.infrastructure.persistence.skill.MybatisAgentSkillStore;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import io.agentscope.harness.agent.skill.SkillResources;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.assertj.core.api.ThrowableAssert;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentSkillsRuntimeTest {
  private static final String CUSTOM_SKILL_MD =
      """
      ---
      name: release-notes
      description: 按变更列表生成发布说明与升级注意事项。
      ---

      # 发布说明编写规范

      按新增、修复、破坏性变更分组输出。
      """;

  @Test
  void crudOptimisticLockQuotaToggleOwnershipAndTaskFreezing() {
    InMemorySkillStore store = new InMemorySkillStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog();
    SkillUrlFetcher fetcher = mock(SkillUrlFetcher.class);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service = new AgentSkills(builtIns, store, fetcher, clock);

    // 初始包含 3 个默认启用的内置技能
    List<AgentSkillSummary> initial = service.list("alice", null, null);
    assertThat(initial)
        .extracting(AgentSkillSummary::id)
        .containsExactly(
            "builtin:knowledge-synthesis",
            "builtin:data-analysis-chart",
            "builtin:technical-writing");

    // 保留内置名冲突 409
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    "---\nname: technical-writing\ndescription: duplicate\n---\nbody",
                    List.of(),
                    true)),
        ErrorCode.OPERATION_CONFLICT);

    // 创建用户技能 + 附带文件
    AgentSkillDetail created =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                CUSTOM_SKILL_MD,
                List.of(new AgentSkillFileInput("references/checklist.md", "- [ ] 检查回滚步骤")),
                true));
    assertThat(created.builtin()).isFalse();
    assertThat(created.revision()).isEqualTo(1L);
    assertThat(created.fileCount()).isEqualTo(1);

    // 同账号重名冲突 409，跨账号可同名
    assertError(
        () ->
            service.create("alice", new CreateAgentSkillCommand(CUSTOM_SKILL_MD, List.of(), true)),
        ErrorCode.OPERATION_CONFLICT);
    AgentSkillDetail bobCopy =
        service.create("bob", new CreateAgentSkillCommand(CUSTOM_SKILL_MD, List.of(), true));
    assertThat(bobCopy.id()).isNotEqualTo(created.id());

    // 跨账号访问/修改/删除均为 404
    assertError(() -> service.get("bob", created.id()), ErrorCode.NOT_FOUND);
    assertError(
        () ->
            service.update(
                "bob",
                created.id(),
                new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, List.of(), true)),
        ErrorCode.NOT_FOUND);
    assertError(() -> service.delete("bob", created.id()), ErrorCode.NOT_FOUND);

    // 乐观锁更新与冲突
    AgentSkillDetail updated =
        service.update(
            "alice",
            created.id(),
            new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD + "\n补充细节。", List.of(), true));
    assertThat(updated.revision()).isEqualTo(2L);
    assertError(
        () ->
            service.update(
                "alice",
                created.id(),
                new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, List.of(), true)),
        ErrorCode.REVISION_CONFLICT);

    // 内置技能只可开关，不可编辑/删除
    AgentSkillSummary toggledBuiltIn =
        service.toggleEnabled("alice", "builtin:technical-writing", false);
    assertThat(toggledBuiltIn.enabled()).isFalse();
    assertThat(service.get("bob", "builtin:technical-writing").enabled()).isTrue();
    assertError(
        () ->
            service.update(
                "alice",
                "builtin:technical-writing",
                new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, List.of(), true)),
        ErrorCode.INVALID_INPUT);
    assertError(
        () -> service.delete("alice", "builtin:technical-writing"), ErrorCode.INVALID_INPUT);

    // 冻结任务技能：已启用的内置与用户技能 + 本次显式指定的已停用内置技能
    List<FrozenSkill> frozen =
        service.freezeForTask("alice", List.of("builtin:technical-writing", created.id()));
    assertThat(frozen)
        .extracting(FrozenSkill::id)
        .containsExactly(
            "builtin:knowledge-synthesis",
            "builtin:data-analysis-chart",
            "builtin:technical-writing",
            created.id());
    assertThat(frozen)
        .filteredOn(FrozenSkill::pinned)
        .extracting(FrozenSkill::id)
        .containsExactly("builtin:technical-writing", created.id());

    // 跨账号 skillIds 拒绝 404，超 5 项拒绝 400
    assertError(() -> service.freezeForTask("bob", List.of(created.id())), ErrorCode.NOT_FOUND);
    assertError(
        () -> service.freezeForTask("alice", List.of("a", "b", "c", "d", "e", "f")),
        ErrorCode.INVALID_INPUT);

    // 50 技能配额
    for (int i = 0; i < AgentSkills.MAX_USER_SKILLS - 1; i++) {
      service.create(
          "alice",
          new CreateAgentSkillCommand(
              "---\nname: quota-skill-" + i + "\ndescription: quota\n---\nbody", List.of(), false));
    }
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    "---\nname: quota-overflow\ndescription: overflow\n---\nbody",
                    List.of(),
                    true)),
        ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void userSkillRepositoryAndHarnessSkillMiddlewareWorkInNonSandboxAndSandboxPaths() {
    InMemorySkillStore store = new InMemorySkillStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog();
    AgentSkills service =
        new AgentSkills(
            builtIns,
            store,
            mock(SkillUrlFetcher.class),
            Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC));
    List<FrozenSkill> frozen =
        service.freezeForTask("alice", List.of("builtin:data-analysis-chart"));

    // 1. UserSkillRepository 权限与沙箱路径提示差异校验
    UserSkillRepository nonSandboxRepo = new UserSkillRepository(service, "alice", frozen, false);
    UserSkillRepository sandboxRepo = new UserSkillRepository(service, "alice", frozen, true);
    RuntimeContext aliceCtx = RuntimeContext.builder().userId("alice").build();
    RuntimeContext bobCtx = RuntimeContext.builder().userId("bob").build();

    assertThat(nonSandboxRepo.getAllSkills(bobCtx)).isEmpty();
    assertThat(nonSandboxRepo.getAllSkills(aliceCtx)).hasSize(3);

    SkillResources nonSandboxRes = nonSandboxRepo.resourcesFor("data-analysis-chart", aliceCtx);
    assertThat(nonSandboxRes.list()).containsExactly("SKILL.md", "references/chart-style.md");
    assertThat(nonSandboxRes.read("SKILL.md").orElseThrow())
        .doesNotContain("/home/user/workspace/skills/data-analysis-chart/");
    assertThat(nonSandboxRes.read("references/chart-style.md").orElseThrow()).isNotBlank();

    SkillResources sandboxRes = sandboxRepo.resourcesFor("data-analysis-chart", aliceCtx);
    assertThat(sandboxRes.read("SKILL.md").orElseThrow())
        .contains("/home/user/workspace/skills/data-analysis-chart/");

    // 2. 非沙箱 HarnessAgent 通过真实 HarnessSkillMiddleware 暴露 <available_skills> 与
    // load_skill_through_path
    String chartSkillId =
        nonSandboxRepo.getAllSkills(aliceCtx).stream()
            .filter(skill -> "data-analysis-chart".equals(skill.getName()))
            .findFirst()
            .orElseThrow()
            .getSkillId();
    AtomicInteger turn = new AtomicInteger();
    List<String> capturedSystemPrompts = new ArrayList<>();
    List<String> capturedToolResults = new ArrayList<>();
    Model mockModel =
        new Model() {
          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            for (Msg msg : messages) {
              if (msg.getRole() == MsgRole.SYSTEM) {
                capturedSystemPrompts.add(msg.getTextContent());
              }
              if (msg.getRole() == MsgRole.TOOL) {
                msg.getContentBlocks(ToolResultBlock.class)
                    .forEach(block -> capturedToolResults.add(block.getOutput().toString()));
              }
            }
            if (turn.getAndIncrement() == 0) {
              assertThat(tools).extracting(ToolSchema::getName).contains("load_skill_through_path");
              return Flux.just(
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("call-skill-1")
                                  .name("load_skill_through_path")
                                  .input(
                                      Map.of(
                                          "skillId",
                                          chartSkillId,
                                          "path",
                                          "references/chart-style.md"))
                                  .build()))
                      .build());
            }
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("已读取技能规范").build()))
                    .build());
          }

          @Override
          public String getModelName() {
            return "test-model";
          }
        };

    TaskStore taskStore = mock(TaskStore.class);
    when(taskStore.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("alice")
            .taskId("t-skill")
            .kind(TaskKind.AGENT)
            .policy(
                ExecutionPolicySnapshot.builder()
                    .ownerId("alice")
                    .taskId("t-skill")
                    .budgetEpoch(1)
                    .limits(ExecutionLimits.defaults())
                    .modelId("model")
                    .modelVersion("v1")
                    .initialOptions(ModelExecutionOptions.defaults())
                    .build())
            .build();
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(
            taskStore, lease, () -> true, Schedulers.immediate(), mock(PersonalMemoryStore.class));

    HarnessAgent nonSandboxAgent =
        HarnessFactory.agent(
            mockModel,
            new InMemoryAgentStateStore(),
            new Toolkit(),
            execution,
            List.of(nonSandboxRepo),
            Set.of("load_skill_through_path"),
            Set.of());
    try {
      Msg reply =
          nonSandboxAgent
              .call(Msg.builder().role(MsgRole.USER).textContent("帮我画图").build(), aliceCtx)
              .block();
      assertThat(reply.getTextContent()).isEqualTo("已读取技能规范");
      assertThat(capturedSystemPrompts)
          .anySatisfy(
              prompt ->
                  assertThat(prompt)
                      .contains("<available_skills>")
                      .contains("data-analysis-chart")
                      .contains("knowledge-synthesis"));
      assertThat(capturedToolResults)
          .anySatisfy(result -> assertThat(result).contains("配色").contains("图表"));
    } finally {
      nonSandboxAgent.close();
    }
  }

  @Test
  void sandboxSkillProjectorMountsSkillMdAndAttachedFilesReadOnlyAndEnforcesBudget()
      throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog();
    AgentSkills service =
        new AgentSkills(
            builtIns,
            store,
            mock(SkillUrlFetcher.class),
            Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC));
    SandboxSkillProjector projector = new SandboxSkillProjector(service);

    FencedSandbox sandbox = mock(FencedSandbox.class);
    E2bRunSession session = mock(E2bRunSession.class);
    when(session.sandbox()).thenReturn(sandbox);
    ExecutionLease lease = ExecutionLease.builder().ownerId("alice").taskId("t1").build();

    List<FrozenSkill> frozen = service.freezeForTask("alice", List.of());
    projector.project(lease, session, frozen);

    verify(sandbox).projectReadOnly(eq("skills/knowledge-synthesis/SKILL.md"), any(byte[].class));
    verify(sandbox).projectReadOnly(eq("skills/data-analysis-chart/SKILL.md"), any(byte[].class));
    verify(sandbox)
        .projectReadOnly(
            eq("skills/data-analysis-chart/references/chart-style.md"), any(byte[].class));
    verify(sandbox).projectReadOnly(eq("skills/technical-writing/SKILL.md"), any(byte[].class));

    // 超文件数预算（>320）触发 PAYLOAD_TOO_LARGE
    List<FrozenSkill> overflow = new ArrayList<>();
    for (int i = 0; i < SandboxSkillProjector.MAX_PROJECTED_FILES + 1; i++) {
      overflow.add(frozen.getFirst());
    }
    assertError(() -> projector.project(lease, session, overflow), ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void listAndFreezeForTaskUseSummaryProjectionWithoutReadingFullSkillBodies() {
    InMemorySkillStore delegate = new InMemorySkillStore();
    AgentSkillStore store = spy(delegate);
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog();
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service = new AgentSkills(builtIns, store, mock(SkillUrlFetcher.class), clock);

    AgentSkillDetail withFile =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                CUSTOM_SKILL_MD,
                List.of(
                    new AgentSkillFileInput("references/checklist.md", "- [ ] 检查回滚步骤"),
                    new AgentSkillFileInput("scripts/check.sh", "echo ok")),
                true));
    AgentSkillDetail disabledNoFiles =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                "---\nname: dormant-skill\ndescription: 已停用无附带文件\n---\nbody", List.of(), false));

    List<AgentSkillSummary> listed = service.list("alice", null, null);
    AgentSkillSummary withFileSummary =
        listed.stream().filter(s -> s.id().equals(withFile.id())).findFirst().orElseThrow();
    assertThat(withFileSummary.fileCount()).isEqualTo(2);
    assertThat(withFileSummary.files())
        .extracting(AgentSkillFileSummary::path)
        .containsExactly("references/checklist.md", "scripts/check.sh");
    assertThat(withFileSummary).isEqualTo(withFile.summary());

    List<FrozenSkill> frozen = service.freezeForTask("alice", List.of(disabledNoFiles.id()));
    assertThat(frozen)
        .filteredOn(s -> s.id().equals(withFile.id()))
        .singleElement()
        .satisfies(
            f -> {
              assertThat(f.hasFiles()).isTrue();
              assertThat(f.pinned()).isFalse();
              assertThat(f.revision()).isEqualTo(1L);
            });
    assertThat(frozen)
        .filteredOn(s -> s.id().equals(disabledNoFiles.id()))
        .singleElement()
        .satisfies(
            f -> {
              assertThat(f.hasFiles()).isFalse();
              assertThat(f.pinned()).isTrue();
            });

    verify(store, times(2)).listSummariesByOwner("alice");
    verify(store, never()).listByOwner(anyString());

    // 核验 MybatisAgentSkillStore 摘要投影在 skillMd=null 且仅含 path/size/sha256 时与全量摘要完全一致
    AgentSkillMapper mapper = mock(AgentSkillMapper.class);
    AgentSkillRow summaryRow = new AgentSkillRow();
    summaryRow.setId(withFile.id());
    summaryRow.setOwnerId("alice");
    summaryRow.setName(withFile.name());
    summaryRow.setDescription(withFile.description());
    summaryRow.setSkillMd(null);
    summaryRow.setFilesJson(
        "[{\"path\":\"references/checklist.md\",\"size\":"
            + withFile.files().get(0).size()
            + ",\"sha256\":\""
            + withFile.files().get(0).sha256()
            + "\"},{\"path\":\"scripts/check.sh\",\"size\":"
            + withFile.files().get(1).size()
            + ",\"sha256\":\""
            + withFile.files().get(1).sha256()
            + "\"}]");
    summaryRow.setEnabled(true);
    summaryRow.setSourceKind(withFile.sourceKind());
    summaryRow.setSourceRef(withFile.sourceRef());
    summaryRow.setRevision(withFile.revision());
    summaryRow.setCreatedAt(withFile.createdAt());
    summaryRow.setUpdatedAt(withFile.updatedAt());
    when(mapper.listSummariesByOwner("alice")).thenReturn(List.of(summaryRow));

    MybatisAgentSkillStore mybatisStore = new MybatisAgentSkillStore(mapper);
    List<AgentSkillSummary> mapped = mybatisStore.listSummariesByOwner("alice");
    assertThat(mapped).containsExactly(withFile.summary());
    verify(mapper, never()).listByOwner(anyString());
  }

  @Test
  void inspectAndImportMultiSkillGitHubArchiveTracksConflictsAndSourceRefs() throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog();
    SkillUrlFetcher fetcher = mock(SkillUrlFetcher.class);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service = new AgentSkills(builtIns, store, fetcher, clock);

    ByteArrayOutputStream zipBuf = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(zipBuf)) {
      zip.putNextEntry(new ZipEntry("repo-main/skills/diagram-design/SKILL.md"));
      zip.write(
          "---\nname: diagram-design\ndescription: Branded diagrams\n---\n# Diagram\n"
              .getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("repo-main/skills/diagram-design/assets/card.html"));
      zip.write("<svg></svg>".getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("repo-main/skills/diagram-design/assets/thumb.png"));
      zip.write(new byte[] {(byte) 0x89, 0x50, 0});
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("repo-main/skills/technical-writing/SKILL.md"));
      zip.write(
          "---\nname: technical-writing\ndescription: Conflicts with builtin\n---\nBody\n"
              .getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }
    SkillUrlFetcher.FetchedSkillSource.Archive archive =
        new SkillUrlFetcher.FetchedSkillSource.Archive(
            "github_repo",
            "https://github.com/acme/repo",
            "acme",
            "repo",
            "HEAD",
            "",
            zipBuf.toByteArray());
    when(fetcher.fetchSource("acme/repo")).thenReturn(archive);

    AgentSkillUrlInspection before = service.inspectUrl("alice", "acme/repo");
    assertThat(before.sourceType()).isEqualTo("github_repo");
    assertThat(before.canonicalUrl()).isEqualTo("https://github.com/acme/repo");
    assertThat(before.skills()).hasSize(2);

    AgentSkillUrlCandidate diagram = before.skills().get(0);
    assertThat(diagram.skillPath()).isEqualTo("skills/diagram-design");
    assertThat(diagram.name()).isEqualTo("diagram-design");
    assertThat(diagram.fileCount()).isEqualTo(1);
    assertThat(diagram.skippedFileCount()).isEqualTo(1);
    assertThat(diagram.alreadyInstalled()).isFalse();
    assertThat(diagram.conflictWithBuiltIn()).isFalse();

    AgentSkillUrlCandidate conflict = before.skills().get(1);
    assertThat(conflict.conflictWithBuiltIn()).isTrue();

    // 多技能仓库未指定 skillPath 时拒绝 400
    assertError(() -> service.importUrl("alice", "acme/repo", null), ErrorCode.INVALID_INPUT);

    // 指定 skillPath 安装成功，附带文件与规范 sourceRef 均完整保留
    AgentSkillDetail installed = service.importUrl("alice", "acme/repo", "skills/diagram-design");
    assertThat(installed.name()).isEqualTo("diagram-design");
    assertThat(installed.fileCount()).isEqualTo(1);
    assertThat(installed.files().getFirst().path()).isEqualTo("assets/card.html");
    assertThat(installed.sourceRef())
        .isEqualTo("https://github.com/acme/repo/tree/HEAD/skills/diagram-design");

    // 再次解析显示 alreadyInstalled=true
    AgentSkillUrlInspection after = service.inspectUrl("alice", "acme/repo");
    assertThat(after.skills().get(0).alreadyInstalled()).isTrue();
  }

  private static void assertError(ThrowableAssert.ThrowingCallable action, ErrorCode expected) {
    assertThatThrownBy(action)
        .isInstanceOf(BusinessException.class)
        .extracting(ex -> ((BusinessException) ex).getCode())
        .isEqualTo(expected);
  }

  private static class InMemorySkillStore implements AgentSkillStore {
    private final Map<String, StoredAgentSkill> skills = new LinkedHashMap<>();
    private final Map<String, Map<String, Boolean>> prefs = new HashMap<>();

    @Override
    public List<StoredAgentSkill> listByOwner(String ownerId) {
      return skills.values().stream()
          .filter(skill -> skill.ownerId().equals(ownerId))
          .sorted(Comparator.comparing(StoredAgentSkill::updatedAt).reversed())
          .toList();
    }

    @Override
    public List<AgentSkillSummary> listSummariesByOwner(String ownerId) {
      return skills.values().stream()
          .filter(skill -> skill.ownerId().equals(ownerId))
          .sorted(Comparator.comparing(StoredAgentSkill::updatedAt).reversed())
          .map(StoredAgentSkill::summary)
          .toList();
    }

    @Override
    public Optional<StoredAgentSkill> findById(String ownerId, String id) {
      StoredAgentSkill found = skills.get(id);
      return found != null && found.ownerId().equals(ownerId)
          ? Optional.of(found)
          : Optional.empty();
    }

    @Override
    public Optional<StoredAgentSkill> findByName(String ownerId, String name) {
      return skills.values().stream()
          .filter(skill -> skill.ownerId().equals(ownerId) && skill.name().equals(name))
          .findFirst();
    }

    @Override
    public int countByOwner(String ownerId) {
      return (int) skills.values().stream().filter(s -> s.ownerId().equals(ownerId)).count();
    }

    @Override
    public boolean insert(StoredAgentSkill skill) {
      if (findByName(skill.ownerId(), skill.name()).isPresent()) {
        return false;
      }
      skills.put(skill.id(), skill);
      return true;
    }

    @Override
    public boolean update(StoredAgentSkill skill, long expectedRevision) {
      StoredAgentSkill existing = skills.get(skill.id());
      if (existing == null
          || !existing.ownerId().equals(skill.ownerId())
          || existing.revision() != expectedRevision) {
        return false;
      }
      skills.put(skill.id(), skill);
      return true;
    }

    @Override
    public boolean updateEnabled(String ownerId, String id, boolean enabled, Instant updatedAt) {
      StoredAgentSkill existing = skills.get(id);
      if (existing == null || !existing.ownerId().equals(ownerId)) {
        return false;
      }
      skills.put(id, existing.toBuilder().enabled(enabled).updatedAt(updatedAt).build());
      return true;
    }

    @Override
    public boolean delete(String ownerId, String id) {
      StoredAgentSkill existing = skills.get(id);
      if (existing == null || !existing.ownerId().equals(ownerId)) {
        return false;
      }
      skills.remove(id);
      return true;
    }

    @Override
    public Map<String, Boolean> findPreferences(String ownerId) {
      return Map.copyOf(prefs.getOrDefault(ownerId, Map.of()));
    }

    @Override
    public void upsertPreference(
        String ownerId, String skillId, boolean enabled, Instant updatedAt) {
      prefs.computeIfAbsent(ownerId, ignored -> new HashMap<>()).put(skillId, enabled);
    }
  }

  @Test
  void inspectAndImportUseEnabledOutboundProxyNarrowSubpathFilterAndRejectOversizedFilesJson()
      throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog();
    SkillUrlFetcher fetcher = mock(SkillUrlFetcher.class);
    ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service = new AgentSkills(builtIns, store, fetcher, clock, toolServices);

    ToolServiceConnection proxyConn =
        new ToolServiceConnection(
            "alice",
            ToolServiceProvider.OUTBOUND_PROXY,
            "ver-1",
            "proxy-token",
            null,
            false,
            "https://proxy.example.com");
    when(toolServices.current("alice", ToolServiceProvider.OUTBOUND_PROXY))
        .thenReturn(Optional.of(proxyConn));

    // 多技能仓库中存在一个超大异常目录（> 10 MiB 原始技能）与合法目标目录；指定 skillPath 时跳过无关目录解压。
    ByteArrayOutputStream zipBuffer = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(zipBuffer)) {
      zip.putNextEntry(new ZipEntry("repo-main/skills/valid-one/SKILL.md"));
      zip.write(CUSTOM_SKILL_MD.getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();

      zip.putNextEntry(new ZipEntry("repo-main/skills/broken-giant/SKILL.md"));
      zip.write(
          """
          ---
          name: broken-giant
          description: huge sibling
          ---
          # Giant
          """
              .getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();

      zip.putNextEntry(new ZipEntry("repo-main/skills/broken-giant/big.txt"));
      zip.write("a".repeat(11 * 1024 * 1024).getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }
    SkillUrlFetcher.FetchedSkillSource.Archive multiArchive =
        new SkillUrlFetcher.FetchedSkillSource.Archive(
            "github_repo",
            "https://github.com/org/skills",
            "org",
            "skills",
            "HEAD",
            "",
            zipBuffer.toByteArray());
    when(fetcher.fetchSource(
            eq("org/skills"),
            eq(new SkillUrlFetcher.OutboundProxy("https://proxy.example.com", "proxy-token"))))
        .thenReturn(multiArchive);

    AgentSkillDetail imported = service.importUrl("alice", "org/skills", "skills/valid-one");
    assertThat(imported.name()).isEqualTo("release-notes");
    verify(fetcher)
        .fetchSource(
            "org/skills",
            new SkillUrlFetcher.OutboundProxy("https://proxy.example.com", "proxy-token"));

    // 验证 raw 内容虽 <= 10 MiB，但 JSON 转义（大量引号 \"）超出 16 MiB files_json 上限时返回 PAYLOAD_TOO_LARGE (413)。
    String heavyQuotes = "\"".repeat(450 * 1024);
    List<AgentSkillFileInput> escapingHeavyFiles = new ArrayList<>();
    for (int i = 0; i < 20; i++) {
      escapingHeavyFiles.add(new AgentSkillFileInput("part-" + i + ".txt", heavyQuotes));
    }
    CreateAgentSkillCommand oversizedJsonCmd =
        new CreateAgentSkillCommand(CUSTOM_SKILL_MD, escapingHeavyFiles, true);
    assertThatThrownBy(() -> service.create("alice", oversizedJsonCmd))
        .isInstanceOfSatisfying(
            BusinessException.class,
            err -> assertThat(err.getCode()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
  }
}
