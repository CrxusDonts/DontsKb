package com.donts.backend.agent.skill;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.PromptFixtures;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.BuiltInSkillCatalog;
import com.donts.backend.agent.application.skill.SkillArchiveReader;
import com.donts.backend.agent.application.skill.SkillBundleArchive;
import com.donts.backend.agent.application.skill.SkillContentValidator;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlCandidate;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.application.skill.dto.CreateAgentSkillCommand;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.skill.dto.StoredAgentSkill;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.agent.application.skill.port.AgentSkillStore;
import com.donts.backend.agent.application.skill.port.SkillBundleStore;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.skill.SkillToolHandler;
import com.donts.backend.agent.infrastructure.persistence.skill.AgentSkillMapper;
import com.donts.backend.agent.infrastructure.persistence.skill.AgentSkillRow;
import com.donts.backend.agent.infrastructure.persistence.skill.MybatisAgentSkillStore;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.skill.AgentScopeSkillMarkdownParser;
import com.donts.backend.asset.api.AssetApi;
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
import io.agentscope.core.tool.SchemaOnlyTool;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Duration;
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
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.assertj.core.api.ThrowableAssert;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class AgentSkillsRuntimeTest {
  private static final SkillMarkdownParser PARSER = new AgentScopeSkillMarkdownParser();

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
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    SkillUrlFetcher fetcher = mock(SkillUrlFetcher.class);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service =
        new AgentSkills(builtIns, store, fetcher, clock, bundles, null, null, PARSER);

    // 初始包含 4 个默认启用的内置技能
    List<AgentSkillSummary> initial = service.list("alice", null, null);
    assertThat(initial)
        .extracting(AgentSkillSummary::id)
        .containsExactly(
            "builtin:knowledge-synthesis",
            "builtin:data-analysis-chart",
            "builtin:technical-writing",
            "builtin:interactive-visual");

    // 保留内置名冲突 409，且不上传孤儿 bundle
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    "---\nname: technical-writing\ndescription: duplicate\n---\nbody",
                    List.of(),
                    true)),
        ErrorCode.OPERATION_CONFLICT);
    assertThat(bundles.storedCount()).isZero();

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
    String createdBundleId = store.findById("alice", created.id()).orElseThrow().bundleAssetId();
    assertThat(bundles.contains(createdBundleId)).isTrue();

    // 同账号重名冲突 409（含附带文件时必须补偿清理已上传的 bundle；0 附带文件根本不上传）
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    CUSTOM_SKILL_MD,
                    List.of(new AgentSkillFileInput("references/dup.md", "dup")),
                    true)),
        ErrorCode.OPERATION_CONFLICT);
    assertThat(bundles.discardedAssetIds).hasSize(1);
    assertThat(bundles.storedCount()).isEqualTo(1);

    // 跨账号可同名，且 0 附带文件技能不触碰 R2
    int uploadsBeforeZeroFile = bundles.uploadCalls.get();
    AgentSkillDetail bobCopy =
        service.create("bob", new CreateAgentSkillCommand(CUSTOM_SKILL_MD, List.of(), true));
    assertThat(bobCopy.id()).isNotEqualTo(created.id());
    assertThat(bundles.uploadCalls.get()).isEqualTo(uploadsBeforeZeroFile);
    StoredAgentSkill bobStored = store.findById("bob", bobCopy.id()).orElseThrow();
    assertThat(bobStored.bundleAssetId()).isNull();
    assertThat(bobStored.bundleSha256()).isNull();
    assertThat(bobStored.bundleSize()).isNull();
    assertThat(bundles.storedCount()).isEqualTo(1);

    // 跨账号访问/修改/删除均为 404
    assertError(() -> service.get("bob", created.id()), ErrorCode.NOT_FOUND);
    assertError(
        () -> service.getFile("bob", created.id(), "references/checklist.md"), ErrorCode.NOT_FOUND);
    assertError(
        () ->
            service.update(
                "bob",
                created.id(),
                new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, true, null, null)),
        ErrorCode.NOT_FOUND);
    assertError(() -> service.delete("bob", created.id()), ErrorCode.NOT_FOUND);

    // GET 详情单 SQL 零 R2（即使有附带文件也不读 R2，仅返回摘要）
    int readsBeforeGetWithFiles = bundles.readCalls.get();
    AgentSkillDetail fetchedWithFiles = service.get("alice", created.id());
    assertThat(fetchedWithFiles.files())
        .extracting(AgentSkillFileSummary::path)
        .containsExactly("references/checklist.md");
    assertThat(bundles.readCalls.get()).isEqualTo(readsBeforeGetWithFiles);

    // 1. 纯 SKILL.md 更新走零 R2 快路径：不读不写 R2，原 bundleAssetId 不变
    int readsBeforeFastPath = bundles.readCalls.get();
    int uploadsBeforeFastPath = bundles.uploadCalls.get();
    AgentSkillDetail fastUpdated =
        service.update(
            "alice",
            created.id(),
            new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD + "\n纯正文修订。", true, null, null));
    assertThat(fastUpdated.revision()).isEqualTo(2L);
    assertThat(fastUpdated.fileCount()).isEqualTo(1);
    assertThat(bundles.readCalls.get()).isEqualTo(readsBeforeFastPath);
    assertThat(bundles.uploadCalls.get()).isEqualTo(uploadsBeforeFastPath);
    assertThat(store.findById("alice", created.id()).orElseThrow().bundleAssetId())
        .isEqualTo(createdBundleId);

    // 2. 删除最后一个附带文件 -> bundle_* 置为 NULL、不上传空 ZIP，并异步清理旧 bundle
    AgentSkillDetail updated =
        service.update(
            "alice",
            created.id(),
            new UpdateAgentSkillCommand(
                2L, CUSTOM_SKILL_MD + "\n补充细节。", true, null, List.of("references/checklist.md")));
    assertThat(updated.revision()).isEqualTo(3L);
    assertThat(updated.fileCount()).isZero();
    StoredAgentSkill clearedStored = store.findById("alice", created.id()).orElseThrow();
    assertThat(clearedStored.bundleAssetId()).isNull();
    assertThat(clearedStored.bundleSha256()).isNull();
    assertThat(clearedStored.bundleSize()).isNull();
    awaitUntil(() -> !bundles.contains(createdBundleId));
    assertThat(bundles.storedCount()).isZero();

    // 过期修订返回 409 REVISION_CONFLICT 且不触碰 R2
    assertError(
        () ->
            service.update(
                "alice",
                created.id(),
                new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, true, null, null)),
        ErrorCode.REVISION_CONFLICT);
    assertThat(bundles.storedCount()).isZero();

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
                new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, true, null, null)),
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
            "builtin:interactive-visual",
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

    // 删除 bob 的 0 文件自定义技能不触碰 R2
    service.delete("bob", bobCopy.id());
    assertThat(bundles.storedCount()).isZero();

    // 50 技能配额（0 文件创建不上传 R2；超限时若有附带文件则补偿清理已上传 bundle）
    for (int i = 0; i < AgentSkills.MAX_USER_SKILLS - 1; i++) {
      service.create(
          "alice",
          new CreateAgentSkillCommand(
              "---\nname: quota-skill-" + i + "\ndescription: quota\n---\nbody", List.of(), false));
    }
    int beforeOverflow = bundles.storedCount();
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    "---\nname: quota-overflow\ndescription: overflow\n---\nbody",
                    List.of(new AgentSkillFileInput("references/a.md", "overflow")),
                    true)),
        ErrorCode.PAYLOAD_TOO_LARGE);
    assertThat(bundles.storedCount()).isEqualTo(beforeOverflow);
    service.close();
  }

  @Test
  void userSkillRepositoryAndHarnessSkillMiddlewareWorkWithoutUnnecessaryBundleReads() {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    AgentSkills service =
        new AgentSkills(
            builtIns,
            store,
            mock(SkillUrlFetcher.class),
            Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC),
            bundles,
            null,
            null,
            PARSER);

    AgentSkillDetail custom =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                CUSTOM_SKILL_MD,
                List.of(new AgentSkillFileInput("references/checklist.md", "- [ ] 检查回滚步骤")),
                true));
    List<FrozenSkill> frozen =
        service.freezeForTask("alice", List.of("builtin:data-analysis-chart"));

    // 1. 非沙箱 HarnessAgent 通过 AgentPromptComposer + SkillToolHandler 暴露 <available_skills> 与
    // load_skill
    RunLease lease = RunLease.builder().ownerId("alice").taskId("t-skill").build();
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
              assertThat(tools).extracting(ToolSchema::getName).contains("load_skill");
              return Flux.just(
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("call-skill-1")
                                  .name("load_skill")
                                  .input(
                                      Map.of(
                                          "name",
                                          "data-analysis-chart",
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

    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    ExecutionPolicySnapshot policy =
        ExecutionPolicySnapshot.builder()
            .ownerId("alice")
            .taskId("t-skill")
            .budgetEpoch(1)
            .limits(ExecutionLimits.defaults())
            .modelId("model")
            .modelVersion("v1")
            .initialOptions(ModelExecutionOptions.defaults())
            .build();
    CapabilitySnapshot snapshot = skillSnapshot("t-skill", frozen);
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);

    Toolkit nonSandboxToolkit = toolkitForSkills(snapshot);
    nonSandboxToolkit.registerTool(
        new SkillToolHandler(service, lease, frozen, false, null, Schedulers.immediate()));
    RuntimeContext aliceCtx = RuntimeContext.builder().userId("alice").build();
    HarnessAgent nonSandboxAgent =
        HarnessFactory.agent(
            mockModel, new InMemoryAgentStateStore(), nonSandboxToolkit, execution, snapshot);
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
                      .contains("knowledge-synthesis")
                      .doesNotContain("_dontskb-agent-skills-v1"));
      assertThat(capturedToolResults)
          .anySatisfy(result -> assertThat(result).contains("配色").contains("图表"));
      assertThat(custom.id()).isNotBlank();
    } finally {
      nonSandboxAgent.close();
    }
  }

  @Test
  void loadSkillThroughPathReturnsFullSkillMdBodyAndSandboxHintWithoutReadingBundle() {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    AgentSkills service =
        new AgentSkills(
            builtIns,
            store,
            mock(SkillUrlFetcher.class),
            Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC),
            bundles,
            null,
            null,
            PARSER);

    service.create(
        "alice",
        new CreateAgentSkillCommand(
            CUSTOM_SKILL_MD,
            List.of(new AgentSkillFileInput("scripts/render.py", "print('render')")),
            true));
    List<FrozenSkill> frozen = service.freezeForTask("alice", List.of());
    RuntimeContext aliceCtx = RuntimeContext.builder().userId("alice").build();

    int readsBefore = bundles.readCalls.get();
    AtomicInteger turn = new AtomicInteger();
    List<String> capturedToolResults = new ArrayList<>();
    Model mockModel =
        new Model() {
          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            for (Msg msg : messages) {
              if (msg.getRole() == MsgRole.TOOL) {
                msg.getContentBlocks(ToolResultBlock.class)
                    .forEach(block -> capturedToolResults.add(block.getOutput().toString()));
              }
            }
            if (turn.getAndIncrement() == 0) {
              return Flux.just(
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("call-skill-md")
                                  .name("load_skill")
                                  .input(Map.of("name", "release-notes"))
                                  .build()))
                      .build());
            }
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("已获取完整 SKILL.md").build()))
                    .build());
          }

          @Override
          public String getModelName() {
            return "test-model";
          }
        };

    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    RunLease lease = RunLease.builder().ownerId("alice").taskId("t-skill-md").build();
    ExecutionPolicySnapshot policy =
        ExecutionPolicySnapshot.builder()
            .ownerId("alice")
            .taskId("t-skill-md")
            .budgetEpoch(1)
            .limits(ExecutionLimits.defaults())
            .modelId("model")
            .modelVersion("v1")
            .initialOptions(ModelExecutionOptions.defaults())
            .build();
    CapabilitySnapshot snapshot = skillSnapshot("t-skill-md", frozen);
    TaskExecutionMiddleware execution =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);

    Toolkit sandboxSkillToolkit = toolkitForSkills(snapshot);
    sandboxSkillToolkit.registerTool(
        new SkillToolHandler(service, lease, frozen, true, null, Schedulers.immediate()));
    HarnessAgent sandboxAgent =
        HarnessFactory.agent(
            mockModel, new InMemoryAgentStateStore(), sandboxSkillToolkit, execution, snapshot);
    try {
      Msg reply =
          sandboxAgent
              .call(Msg.builder().role(MsgRole.USER).textContent("生成发布说明").build(), aliceCtx)
              .block();
      assertThat(reply.getTextContent()).isEqualTo("已获取完整 SKILL.md");
      assertThat(capturedToolResults)
          .singleElement()
          .satisfies(
              result ->
                  assertThat(result)
                      .contains("# 发布说明编写规范")
                      .contains("按新增、修复、破坏性变更分组输出")
                      .contains("/home/user/workspace/skills/release-notes"));
      assertThat(bundles.readCalls.get()).isEqualTo(readsBefore);
    } finally {
      sandboxAgent.close();
    }
  }

  @Test
  @SuppressWarnings("unchecked")
  void sandboxSkillProjectorMountsInitialPinnedActivatedAndSingleLazilyWithPresignSelection()
      throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    AgentSkills service =
        new AgentSkills(
            builtIns,
            store,
            mock(SkillUrlFetcher.class),
            Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC),
            bundles,
            null,
            null,
            PARSER);
    SandboxSkillProjector projector = new SandboxSkillProjector(service);

    AgentSkillDetail pinnedCustom =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                "---\nname: pinned-skill\ndescription: pinned\n---\n# Pinned\n",
                List.of(new AgentSkillFileInput("scripts/run.py", "print(1)")),
                true));
    AgentSkillDetail lazyCustom =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                "---\nname: lazy-skill\ndescription: lazy\n---\n# Lazy\n",
                List.of(new AgentSkillFileInput("references/guide.md", "guide")),
                true));
    service.create(
        "alice",
        new CreateAgentSkillCommand(
            "---\nname: unaccessed-skill\ndescription: unaccessed\n---\n# Unaccessed\n",
            List.of(),
            true));

    FencedSandbox sandbox = mock(FencedSandbox.class);
    when(sandbox.allowInternet()).thenReturn(true);
    E2bRunSession session = mock(E2bRunSession.class);
    when(session.sandbox()).thenReturn(sandbox);
    RunLease lease = RunLease.builder().ownerId("alice").taskId("t1").build();

    List<FrozenSkill> frozen = service.freezeForTask("alice", List.of(pinnedCustom.id()));
    bundles.presignEnabled = true;

    // 1. projectInitial 仅挂载 (pinned || activated) && hasFiles()，不再预挂未激活内置技能
    Set<String> mounted =
        projector.projectInitial(
            lease, session, frozen, Set.of("lazy-skill", "data-analysis-chart"));
    assertThat(mounted)
        .containsExactlyInAnyOrder("data-analysis-chart", "pinned-skill", "lazy-skill");

    ArgumentCaptor<List<SkillMountTarget>> targetsCaptor = ArgumentCaptor.forClass(List.class);
    ArgumentCaptor<Set<String>> keepCaptor = ArgumentCaptor.forClass(Set.class);
    verify(sandbox).mountSkills(targetsCaptor.capture(), keepCaptor.capture(), eq(true));
    assertThat(keepCaptor.getValue()).containsExactlyInAnyOrderElementsOf(mounted);
    assertThat(targetsCaptor.getValue())
        .filteredOn(t -> t.name().equals("pinned-skill") || t.name().equals("lazy-skill"))
        .allSatisfy(
            target -> {
              assertThat(target.presignedUrl()).isNotNull();
              assertThat(target.inlineZipBytes()).isNull();
            });
    assertThat(targetsCaptor.getValue())
        .filteredOn(t -> t.name().equals("data-analysis-chart"))
        .singleElement()
        .satisfies(
            target -> {
              assertThat(target.presignedUrl()).isNull();
              assertThat(target.inlineZipBytes()).isNotNull();
            });

    // 2. 离线沙箱时走 inlineZipBytes（无预签名 URL）
    reset(sandbox);
    when(sandbox.allowInternet()).thenReturn(false);
    FrozenSkill lazyFrozen =
        frozen.stream().filter(s -> s.id().equals(lazyCustom.id())).findFirst().orElseThrow();
    projector.mountSingle(lease, session, lazyFrozen);
    ArgumentCaptor<List<SkillMountTarget>> singleCaptor = ArgumentCaptor.forClass(List.class);
    verify(sandbox).mountSkills(singleCaptor.capture(), eq(Set.of("lazy-skill")), eq(false));
    assertThat(singleCaptor.getValue())
        .singleElement()
        .satisfies(
            target -> {
              assertThat(target.name()).isEqualTo("lazy-skill");
              assertThat(target.presignedUrl()).isNull();
              assertThat(target.inlineZipBytes()).isNotNull();
            });

    // 3. 超文件数预算（>1000）触发 PAYLOAD_TOO_LARGE
    FrozenSkill pinnedWithFiles =
        frozen.stream().filter(s -> s.id().equals(pinnedCustom.id())).findFirst().orElseThrow();
    List<FrozenSkill> overflow = new ArrayList<>();
    for (int i = 0; i < SandboxSkillProjector.MAX_PROJECTED_FILES + 1; i++) {
      overflow.add(pinnedWithFiles);
    }
    assertError(
        () -> projector.projectInitial(lease, session, overflow, Set.of()),
        ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void listAndFreezeForTaskUseSummaryProjectionWithoutReadingFullSkillBodiesOrR2() {
    InMemorySkillStore delegate = new InMemorySkillStore();
    AgentSkillStore store = spy(delegate);
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service =
        new AgentSkills(
            builtIns, store, mock(SkillUrlFetcher.class), clock, bundles, null, null, PARSER);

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

    int readsBefore = bundles.readCalls.get();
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
    assertThat(bundles.readCalls.get()).isEqualTo(readsBefore);

    verify(store, times(2)).listSummariesByOwner("alice");
    verify(store, never()).listByOwner(anyString());

    // 核验 MybatisAgentSkillStore 摘要投影在 skillMd=null 且仅含 file_manifest 时与全量摘要完全一致
    AgentSkillMapper mapper = mock(AgentSkillMapper.class);
    AgentSkillRow summaryRow = new AgentSkillRow();
    summaryRow.setId(withFile.id());
    summaryRow.setOwnerId("alice");
    summaryRow.setName(withFile.name());
    summaryRow.setDescription(withFile.description());
    summaryRow.setSkillMd(null);
    summaryRow.setFileManifest(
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

    MybatisAgentSkillStore mybatisStore = new MybatisAgentSkillStore(mapper, null);
    List<AgentSkillSummary> mapped = mybatisStore.listSummariesByOwner("alice");
    assertThat(mapped).containsExactly(withFile.summary());
    verify(mapper, never()).listByOwner(anyString());

    // 核验 MybatisAgentSkillStore 拒绝超过 256 KiB 的 file_manifest
    List<AgentSkillFileSummary> oversizedManifest = new ArrayList<>();
    for (int i = 0; i < 1200; i++) {
      oversizedManifest.add(
          new AgentSkillFileSummary(
              "dir-" + i + "/" + "a".repeat(180) + ".md", 10L, "a".repeat(64)));
    }
    StoredAgentSkill oversizedSkill =
        StoredAgentSkill.builder()
            .id(UUID.randomUUID().toString())
            .ownerId("alice")
            .name("oversized-manifest")
            .description("oversized")
            .skillMd(CUSTOM_SKILL_MD)
            .fileManifest(oversizedManifest)
            .bundleAssetId(UUID.randomUUID().toString())
            .bundleSha256("a".repeat(64))
            .bundleSize(128)
            .enabled(true)
            .sourceKind("manual")
            .revision(1L)
            .createdAt(clock.instant())
            .updatedAt(clock.instant())
            .build();
    assertError(() -> mybatisStore.insert(oversizedSkill), ErrorCode.PAYLOAD_TOO_LARGE);
  }

  @Test
  void inspectAndImportMultiSkillGitHubArchiveTracksConflictsAndSourceRefs() throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    SkillUrlFetcher fetcher = mock(SkillUrlFetcher.class);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service =
        new AgentSkills(builtIns, store, fetcher, clock, bundles, null, null, PARSER);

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

  @Test
  void inspectAndImportUseOutboundProxyAndEnforceDeterministicZipBundleLimits() throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    SkillUrlFetcher fetcher = mock(SkillUrlFetcher.class);
    ToolServiceConnections toolServices = mock(ToolServiceConnections.class);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    @SuppressWarnings("unchecked")
    org.springframework.beans.factory.ObjectProvider<ToolServiceConnections> toolServicesProvider =
        mock(org.springframework.beans.factory.ObjectProvider.class);
    when(toolServicesProvider.getIfAvailable()).thenReturn(toolServices);
    AgentSkills service =
        new AgentSkills(
            builtIns, store, fetcher, clock, bundles, toolServicesProvider, null, PARSER);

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

    // 确定性 ZIP 打包（仅含伴生文件，不含 SKILL.md）、解包及单条目直读验证
    List<AgentSkillFile> sampleFiles =
        List.of(
            new AgentSkillFile(
                "scripts/run.py", "print('ok')", 11L, ContentDigests.sha256("print('ok')")),
            new AgentSkillFile("assets/a.txt", "hello", 5L, ContentDigests.sha256("hello")));
    byte[] packedA = SkillBundleArchive.pack(sampleFiles);
    byte[] packedB = SkillBundleArchive.pack(List.of(sampleFiles.get(1), sampleFiles.get(0)));
    assertThat(packedA).isEqualTo(packedB);
    assertThat(readZipEntryNames(packedA)).containsExactly("assets/a.txt", "scripts/run.py");
    assertThat(SkillBundleArchive.unpackAttachedFiles(packedA))
        .extracting(AgentSkillFile::path)
        .containsExactly("assets/a.txt", "scripts/run.py");
    assertThat(SkillBundleArchive.readAttachedFile(packedA, "scripts/run.py"))
        .contains("print('ok')");
    assertThat(SkillBundleArchive.readAttachedFile(packedA, "SKILL.md")).isEmpty();
    assertThat(SkillBundleArchive.readAttachedFile(packedA, "../etc/passwd")).isEmpty();
    assertError(() -> SkillBundleArchive.pack(List.of()), ErrorCode.INVALID_INPUT);

    // 验证 raw 内容虽 <= 10 MiB，但不可压缩数据打包 ZIP 超出 6 MiB 上限时返回 PAYLOAD_TOO_LARGE (413)
    int uploadsBeforeOversized = bundles.uploadCalls.get();
    List<AgentSkillFileInput> incompressibleFiles = new ArrayList<>();
    for (int i = 0; i < 16; i++) {
      incompressibleFiles.add(
          new AgentSkillFileInput(
              "part-" + i + ".txt", deterministicHighEntropyText(i, 480 * 1024)));
    }
    CreateAgentSkillCommand oversizedZipCmd =
        new CreateAgentSkillCommand(CUSTOM_SKILL_MD, incompressibleFiles, true);
    assertError(() -> service.create("alice", oversizedZipCmd), ErrorCode.PAYLOAD_TOO_LARGE);
    assertThat(bundles.uploadCalls.get()).isEqualTo(uploadsBeforeOversized);
    service.close();
  }

  @Test
  void normalizesNfdPathsToNfcInManifestAndBundleAndRejectsColonPaths() throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    Clock clock = Clock.fixed(Instant.parse("2026-11-21T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service =
        new AgentSkills(
            builtIns, store, mock(SkillUrlFetcher.class), clock, bundles, null, null, PARSER);

    // 1. 手动创建时 macOS NFD 路径必须在 file_manifest 与 bundle.zip 中均规范化为 NFC
    String nfdCreatePath = "references/Cafe\u0301.md";
    String nfcCreatePath = "references/Caf\u00e9.md";
    assertThat(Normalizer.isNormalized(nfdCreatePath, Normalizer.Form.NFC)).isFalse();
    assertThat(Normalizer.normalize(nfdCreatePath, Normalizer.Form.NFC)).isEqualTo(nfcCreatePath);

    AgentSkillDetail created =
        service.create(
            "alice",
            new CreateAgentSkillCommand(
                CUSTOM_SKILL_MD,
                List.of(new AgentSkillFileInput(nfdCreatePath, "# 咖啡笔记\n")),
                true));
    assertThat(created.files())
        .extracting(AgentSkillFileSummary::path)
        .containsExactly(nfcCreatePath);
    StoredAgentSkill storedCreated = store.findById("alice", created.id()).orElseThrow();
    assertThat(storedCreated.fileManifest())
        .extracting(AgentSkillFileSummary::path)
        .containsExactly(nfcCreatePath);

    byte[] createdBundleBytes =
        bundles.read("alice", storedCreated.bundleAssetId(), storedCreated.bundleSha256());
    // 新打包的伴生 ZIP 仅含附带文件，不再包含 SKILL.md
    assertThat(readZipEntryNames(createdBundleBytes)).containsExactly(nfcCreatePath);
    assertThat(SkillBundleArchive.readAttachedFile(createdBundleBytes, nfdCreatePath))
        .contains("# 咖啡笔记\n");
    assertThat(SkillBundleArchive.readAttachedFile(createdBundleBytes, nfcCreatePath))
        .contains("# 咖啡笔记\n");

    // 2. macOS .zip 导入中的 NFD 条目路径也必须以 NFC 落入 file_manifest 与 bundle.zip
    String nfdZipRelPath = "references/Re\u0301sume\u0301.md";
    String nfcZipRelPath = "references/R\u00e9sum\u00e9.md";
    String macSkillMd =
        """
        ---
        name: macos-nfd-skill
        description: 验证 macOS NFD 归档路径规范化。
        ---
        # NFD Test
        """;
    ByteArrayOutputStream macZipBuf = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(macZipBuf, StandardCharsets.UTF_8)) {
      zip.putNextEntry(new ZipEntry("macos-skill/SKILL.md"));
      zip.write(macSkillMd.getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("macos-skill/" + nfdZipRelPath));
      zip.write("resume".getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }

    AgentSkillDetail imported =
        service.importFile("alice", "macos-skill.zip", macZipBuf.toByteArray());
    assertThat(imported.files())
        .extracting(AgentSkillFileSummary::path)
        .containsExactly(nfcZipRelPath);
    StoredAgentSkill storedImported = store.findById("alice", imported.id()).orElseThrow();
    assertThat(storedImported.fileManifest())
        .extracting(AgentSkillFileSummary::path)
        .containsExactly(nfcZipRelPath);
    byte[] importedBundleBytes =
        bundles.read("alice", storedImported.bundleAssetId(), storedImported.bundleSha256());
    assertThat(readZipEntryNames(importedBundleBytes)).containsExactly(nfcZipRelPath);

    // 同包中 NFD 与 NFC 指向同一规范路径时按重复路径拒绝
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    "---\nname: dup-nfc\ndescription: dup\n---\nbody",
                    List.of(
                        new AgentSkillFileInput(nfdCreatePath, "a"),
                        new AgentSkillFileInput(nfcCreatePath, "b")),
                    true)),
        ErrorCode.INVALID_INPUT);

    // 3. 含冒号的路径在校验、创建与严格归档读取边界统一以 INVALID_INPUT 拒绝，且不上传孤儿 bundle
    int uploadsBeforeColon = bundles.uploadCalls.get();
    assertThat(SkillContentValidator.isAllowedRelativePath("references/a:b.md")).isFalse();
    assertError(
        () -> SkillContentValidator.validateRelativePath("scripts/c:d.py"),
        ErrorCode.INVALID_INPUT);
    assertError(
        () ->
            service.create(
                "alice",
                new CreateAgentSkillCommand(
                    "---\nname: colon-skill\ndescription: colon\n---\nbody",
                    List.of(new AgentSkillFileInput("references/a:b.md", "bad")),
                    true)),
        ErrorCode.INVALID_INPUT);
    assertThat(bundles.uploadCalls.get()).isEqualTo(uploadsBeforeColon);

    ByteArrayOutputStream colonZipBuf = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(colonZipBuf, StandardCharsets.UTF_8)) {
      zip.putNextEntry(new ZipEntry("SKILL.md"));
      zip.write(macSkillMd.getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("references/a:b.md"));
      zip.write("bad".getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }
    assertError(
        () ->
            SkillArchiveReader.discoverSkillsFromZip(
                colonZipBuf.toByteArray(), null, false, PARSER),
        ErrorCode.INVALID_INPUT);
    service.close();
  }

  @Test
  void incrementalUpdateDeltaValidationAsyncCleanupGetFileLegacyZipAndMountDigestRefresh()
      throws Exception {
    InMemorySkillStore store = new InMemorySkillStore();
    InMemorySkillBundleStore bundles = new InMemorySkillBundleStore();
    BuiltInSkillCatalog builtIns = new BuiltInSkillCatalog(PARSER);
    Clock clock = Clock.fixed(Instant.parse("2026-12-06T00:00:00Z"), ZoneOffset.UTC);
    AgentSkills service =
        new AgentSkills(
            builtIns, store, mock(SkillUrlFetcher.class), clock, bundles, null, null, PARSER);
    try {
      // 1. 内置技能按需单文件读取
      AgentSkillFile builtInFile =
          service.getFile("alice", "builtin:data-analysis-chart", "references/chart-style.md");
      assertThat(builtInFile.path()).isEqualTo("references/chart-style.md");
      assertThat(builtInFile.content()).isNotBlank();
      assertThat(builtInFile.sha256()).matches("[0-9a-f]{64}");
      assertError(
          () -> service.getFile("alice", "builtin:data-analysis-chart", "references/missing.md"),
          ErrorCode.NOT_FOUND);
      assertError(
          () -> service.getFile("alice", "builtin:nonexistent", "references/chart-style.md"),
          ErrorCode.NOT_FOUND);
      assertError(
          () -> service.getFile("alice", "builtin:data-analysis-chart", "../secret.md"),
          ErrorCode.INVALID_INPUT);
      assertError(
          () -> service.getFile("alice", "builtin:data-analysis-chart", "SKILL.md"),
          ErrorCode.INVALID_INPUT);

      // 2. 创建含 2 个附带文件的自定义技能并验证按需 getFile（缺席路径 404 不读 R2）
      AgentSkillDetail created =
          service.create(
              "alice",
              new CreateAgentSkillCommand(
                  CUSTOM_SKILL_MD,
                  List.of(
                      new AgentSkillFileInput("references/a.md", "alpha"),
                      new AgentSkillFileInput("scripts/run.py", "print(1)")),
                  true));
      String bundleV1 = store.findById("alice", created.id()).orElseThrow().bundleAssetId();
      assertThat(bundles.uploadCalls.get()).isEqualTo(1);

      int readsBeforeMissing = bundles.readCalls.get();
      assertError(
          () -> service.getFile("alice", created.id(), "references/absent.md"),
          ErrorCode.NOT_FOUND);
      assertThat(bundles.readCalls.get()).isEqualTo(readsBeforeMissing);

      AgentSkillFile readA = service.getFile("alice", created.id(), "references/a.md");
      assertThat(readA.content()).isEqualTo("alpha");
      assertThat(readA.size()).isEqualTo(5L);

      // 3. 增量校验拒绝：null 元素、重复路径、同一路径既删又改（含 NFD/NFC）、删除不存在路径
      int uploadsBeforeBadDelta = bundles.uploadCalls.get();
      List<String> listWithNull = new ArrayList<>();
      listWithNull.add(null);
      List<AgentSkillFileInput> upsertsWithNull = new ArrayList<>();
      upsertsWithNull.add(null);

      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, null, upsertsWithNull, null)),
          ErrorCode.INVALID_INPUT);
      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(1L, CUSTOM_SKILL_MD, null, null, listWithNull)),
          ErrorCode.INVALID_INPUT);
      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(
                      1L,
                      CUSTOM_SKILL_MD,
                      null,
                      List.of(
                          new AgentSkillFileInput("references/c.md", "1"),
                          new AgentSkillFileInput("references/c.md", "2")),
                      null)),
          ErrorCode.INVALID_INPUT);
      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(
                      1L,
                      CUSTOM_SKILL_MD,
                      null,
                      null,
                      List.of("references/a.md", "references/a.md"))),
          ErrorCode.INVALID_INPUT);
      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(
                      1L,
                      CUSTOM_SKILL_MD,
                      null,
                      List.of(new AgentSkillFileInput("references/a.md", "updated")),
                      List.of("references/a.md"))),
          ErrorCode.INVALID_INPUT);
      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(
                      1L, CUSTOM_SKILL_MD, null, null, List.of("references/not-in-manifest.md"))),
          ErrorCode.INVALID_INPUT);
      assertError(
          () ->
              service.update(
                  "alice",
                  created.id(),
                  new UpdateAgentSkillCommand(
                      1L, CUSTOM_SKILL_MD, null, null, List.of("../escape.md"))),
          ErrorCode.INVALID_INPUT);
      assertThat(bundles.uploadCalls.get()).isEqualTo(uploadsBeforeBadDelta);

      // 4. 异步旧 bundle 清理：即使 discardUnreferenced 阻塞，update() 与 delete() 也立即返回
      CountDownLatch updateCleanupEntered = new CountDownLatch(1);
      CountDownLatch releaseUpdateCleanup = new CountDownLatch(1);
      bundles.blockDiscard(updateCleanupEntered, releaseUpdateCleanup);

      AgentSkillDetail deltaUpdated =
          service.update(
              "alice",
              created.id(),
              new UpdateAgentSkillCommand(
                  1L,
                  CUSTOM_SKILL_MD + "\n# v2",
                  null,
                  List.of(
                      new AgentSkillFileInput("references/a.md", "alpha-v2"),
                      new AgentSkillFileInput("references/b.md", "beta")),
                  List.of("scripts/run.py")));
      // update 已立即返回（此时旧 bundle 清理线程仍阻塞在 latch 上）
      assertThat(deltaUpdated.revision()).isEqualTo(2L);
      assertThat(deltaUpdated.files())
          .extracting(AgentSkillFileSummary::path)
          .containsExactly("references/a.md", "references/b.md");
      assertThat(updateCleanupEntered.await(5, TimeUnit.SECONDS)).isTrue();
      assertThat(bundles.contains(bundleV1)).isTrue();

      releaseUpdateCleanup.countDown();
      bundles.clearDiscardBlock();
      awaitUntil(() -> !bundles.contains(bundleV1));

      assertThat(service.getFile("alice", created.id(), "references/a.md").content())
          .isEqualTo("alpha-v2");
      assertThat(service.getFile("alice", created.id(), "references/b.md").content())
          .isEqualTo("beta");
      assertError(
          () -> service.getFile("alice", created.id(), "scripts/run.py"), ErrorCode.NOT_FOUND);

      // 5. 纯 SKILL.md 修改：零 R2 读写，但 SkillMountTarget.mountDigest 随 SKILL.md 刷新
      FrozenSkill frozenBefore =
          service.freezeForTask("alice", List.of(created.id())).stream()
              .filter(s -> s.id().equals(created.id()))
              .findFirst()
              .orElseThrow();
      SkillMountTarget mountBefore =
          service.resolveSandboxMountTarget("alice", frozenBefore, false).orElseThrow();

      int readsBeforeFast = bundles.readCalls.get();
      int uploadsBeforeFast = bundles.uploadCalls.get();
      service.update(
          "alice",
          created.id(),
          new UpdateAgentSkillCommand(
              2L, CUSTOM_SKILL_MD + "\n# v3 only md", null, List.of(), List.of()));
      assertThat(bundles.readCalls.get()).isEqualTo(readsBeforeFast);
      assertThat(bundles.uploadCalls.get()).isEqualTo(uploadsBeforeFast);

      SkillMountTarget mountAfter =
          service.resolveSandboxMountTarget("alice", frozenBefore, false).orElseThrow();
      assertThat(mountAfter.bundleSha256()).isEqualTo(mountBefore.bundleSha256());
      assertThat(mountAfter.skillMd()).contains("# v3 only md");
      assertThat(mountAfter.mountDigest()).isNotEqualTo(mountBefore.mountDigest());

      // 6. 历史含 SKILL.md 的旧 ZIP 解包与增量更新兼容（自动跳过旧 ZIP 中的 SKILL.md）
      ByteArrayOutputStream legacyZipOut = new ByteArrayOutputStream();
      try (ZipOutputStream zip = new ZipOutputStream(legacyZipOut, StandardCharsets.UTF_8)) {
        zip.putNextEntry(new ZipEntry("SKILL.md"));
        zip.write(
            "---\nname: legacy-skill\ndescription: old\n---\nstale"
                .getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
        zip.putNextEntry(new ZipEntry("references/old.md"));
        zip.write("kept".getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
      }
      byte[] legacyZipBytes = legacyZipOut.toByteArray();
      assertThat(SkillBundleArchive.unpackAttachedFiles(legacyZipBytes))
          .extracting(AgentSkillFile::path, AgentSkillFile::content)
          .containsExactly(tuple("references/old.md", "kept"));
      SkillBundleStore.StoredBundle legacyBundle = bundles.upload("alice", legacyZipBytes);
      String legacySkillId = UUID.randomUUID().toString();
      store.insert(
          StoredAgentSkill.builder()
              .id(legacySkillId)
              .ownerId("alice")
              .name("legacy-skill")
              .description("legacy")
              .skillMd("---\nname: legacy-skill\ndescription: legacy\n---\nauthoritative")
              .fileManifest(
                  List.of(
                      new AgentSkillFileSummary(
                          "references/old.md", 4L, ContentDigests.sha256("kept"))))
              .bundleAssetId(legacyBundle.assetId())
              .bundleSha256(legacyBundle.sha256())
              .bundleSize(legacyBundle.size())
              .enabled(true)
              .sourceKind("manual")
              .revision(1L)
              .createdAt(clock.instant())
              .updatedAt(clock.instant())
              .build());
      service.update(
          "alice",
          legacySkillId,
          new UpdateAgentSkillCommand(
              1L,
              "---\nname: legacy-skill\ndescription: legacy\n---\nauthoritative v2",
              null,
              List.of(new AgentSkillFileInput("references/new.md", "fresh")),
              null));
      StoredAgentSkill migrated = store.findById("alice", legacySkillId).orElseThrow();
      byte[] migratedZip = bundles.read("alice", migrated.bundleAssetId(), migrated.bundleSha256());
      assertThat(readZipEntryNames(migratedZip))
          .containsExactly("references/new.md", "references/old.md");

      // 7. 异步 delete 清理：阻塞 discard 时 delete() 仍立即返回，放行后完成删除
      String bundleBeforeDelete =
          store.findById("alice", created.id()).orElseThrow().bundleAssetId();
      CountDownLatch deleteCleanupEntered = new CountDownLatch(1);
      CountDownLatch releaseDeleteCleanup = new CountDownLatch(1);
      bundles.blockDiscard(deleteCleanupEntered, releaseDeleteCleanup);

      service.delete("alice", created.id());
      assertThat(store.findById("alice", created.id())).isEmpty();
      assertThat(deleteCleanupEntered.await(5, TimeUnit.SECONDS)).isTrue();
      assertThat(bundles.contains(bundleBeforeDelete)).isTrue();

      releaseDeleteCleanup.countDown();
      bundles.clearDiscardBlock();
      awaitUntil(() -> !bundles.contains(bundleBeforeDelete));
    } finally {
      service.close();
    }
  }

  private static CapabilitySnapshot skillSnapshot(String taskId, List<FrozenSkill> frozen) {
    return PromptFixtures.snapshot(Set.of(), false, true, false).toBuilder()
        .taskId(taskId)
        .skills(frozen)
        .build();
  }

  private static Toolkit toolkitForSkills(CapabilitySnapshot snapshot) {
    Toolkit toolkit = new Toolkit();
    for (String name : snapshot.toolNames()) {
      if (!"load_skill".equals(name)) {
        toolkit.registerTool(
            new SchemaOnlyTool(name, "fixture", Map.of("type", "object", "properties", Map.of())));
      }
    }
    return toolkit;
  }

  private static List<String> readZipEntryNames(byte[] zipBytes) throws Exception {
    List<String> names = new ArrayList<>();
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        names.add(entry.getName());
      }
    }
    return names;
  }

  private static String deterministicHighEntropyText(int seed, int length) {
    java.util.Random random = new java.util.Random(1000L + seed);
    char[] chars = new char[length];
    String alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+[]{}|;:,.<>?";
    for (int i = 0; i < length; i++) {
      chars[i] = alphabet.charAt(random.nextInt(alphabet.length()));
    }
    return new String(chars);
  }

  private static void awaitUntil(java.util.function.BooleanSupplier condition) {
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
    while (!condition.getAsBoolean()) {
      if (System.nanoTime() >= deadline) {
        fail("Condition was not satisfied within timeout");
      }
      try {
        Thread.sleep(10L);
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        fail("Interrupted while waiting for async condition");
      }
    }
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

  private static final class InMemorySkillBundleStore implements SkillBundleStore {
    private record StoredObject(String ownerId, String sha256, byte[] bytes) {}

    private final Map<String, StoredObject> objects =
        java.util.Collections.synchronizedMap(new LinkedHashMap<>());
    final AtomicInteger uploadCalls = new AtomicInteger();
    final AtomicInteger readCalls = new AtomicInteger();
    final List<String> discardedAssetIds = new CopyOnWriteArrayList<>();
    boolean presignEnabled;
    private volatile CountDownLatch discardEntered;
    private volatile CountDownLatch discardRelease;

    void blockDiscard(CountDownLatch entered, CountDownLatch release) {
      this.discardEntered = entered;
      this.discardRelease = release;
    }

    void clearDiscardBlock() {
      this.discardEntered = null;
      this.discardRelease = null;
    }

    @Override
    public StoredBundle upload(String ownerId, byte[] zipBytes) {
      uploadCalls.incrementAndGet();
      String assetId = UUID.randomUUID().toString();
      byte[] copy = zipBytes.clone();
      String sha256 = ContentDigests.sha256(copy);
      objects.put(assetId, new StoredObject(ownerId, sha256, copy));
      return new StoredBundle(assetId, sha256, copy.length);
    }

    @Override
    public byte[] read(String ownerId, String assetId, String expectedSha256) {
      readCalls.incrementAndGet();
      StoredObject found = objects.get(assetId);
      if (found == null || !found.ownerId().equals(ownerId)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      if (!found.sha256().equals(expectedSha256)) {
        throw new BusinessException(ErrorCode.INTERNAL_ERROR);
      }
      return found.bytes().clone();
    }

    @Override
    public Optional<AssetApi.PresignedDownload> presignRead(
        String ownerId, String assetId, Duration validity) {
      if (!presignEnabled) {
        return Optional.empty();
      }
      StoredObject found = objects.get(assetId);
      if (found == null || !found.ownerId().equals(ownerId)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      return Optional.of(
          new AssetApi.PresignedDownload(
              URI.create("https://r2.example.test/bundles/" + assetId + "?sig=test"),
              found.bytes().length,
              found.sha256(),
              Instant.parse("2026-11-21T00:01:00Z")));
    }

    @Override
    public void discardUnreferenced(String ownerId, String assetId) {
      CountDownLatch entered = discardEntered;
      CountDownLatch release = discardRelease;
      if (entered != null) {
        entered.countDown();
      }
      if (release != null) {
        try {
          release.await(5, TimeUnit.SECONDS);
        } catch (InterruptedException interrupted) {
          Thread.currentThread().interrupt();
        }
      }
      discardedAssetIds.add(assetId);
      StoredObject found = objects.get(assetId);
      if (found != null && found.ownerId().equals(ownerId)) {
        objects.remove(assetId);
      }
    }

    boolean contains(String assetId) {
      return objects.containsKey(assetId);
    }

    int storedCount() {
      return objects.size();
    }
  }
}
