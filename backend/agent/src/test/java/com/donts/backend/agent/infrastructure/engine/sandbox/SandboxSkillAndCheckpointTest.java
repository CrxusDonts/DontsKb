package com.donts.backend.agent.infrastructure.engine.sandbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class SandboxSkillAndCheckpointTest {
  private static final RunLease LEASE =
      RunLease.builder()
          .ownerId("owner-1")
          .taskId("task-1")
          .conversationId("conv-1")
          .runId("run-1")
          .goalRevision(1)
          .build();

  private static final FrozenSkill BUILTIN_UNPINNED =
      FrozenSkill.builder()
          .id("builtin:data-analysis-chart")
          .name("data-analysis-chart")
          .description("数据分析与图表绘制")
          .builtin(true)
          .revision(1)
          .hasFiles(true)
          .pinned(false)
          .build();

  private static final FrozenSkill DIAGRAM_ACTIVATED =
      FrozenSkill.builder()
          .id("builtin:diagram-design")
          .name("diagram-design")
          .description("专业架构图")
          .builtin(true)
          .revision(1)
          .hasFiles(true)
          .pinned(false)
          .build();

  private static final FrozenSkill PINNED_NO_FILES =
      FrozenSkill.builder()
          .id("skill-text-only")
          .name("writing-style")
          .description("纯文本写作规范")
          .builtin(false)
          .revision(1)
          .hasFiles(false)
          .pinned(true)
          .build();

  @Test
  void projectInitialSkipsUnpinnedBuiltinAndRestoresPersistedActivatedSkills() throws Exception {
    AgentSkills skills = mock(AgentSkills.class);
    when(skills.listRuntimeFiles("owner-1", DIAGRAM_ACTIVATED))
        .thenReturn(List.of("SKILL.md", "scripts/export_png.py"));
    when(skills.runtimeByteSize("owner-1", DIAGRAM_ACTIVATED)).thenReturn(4096L);
    SkillMountTarget mountTarget =
        SkillMountTarget.builder()
            .name("diagram-design")
            .skillMd("---\nname: diagram-design\ndescription: 专业架构图\n---\nbody")
            .bundleAssetId("asset-diagram-1")
            .bundleSha256("a".repeat(64))
            .bundleSize(256)
            .presignedUrl(java.net.URI.create("https://r2.example.test/skill.zip"))
            .build();
    when(skills.resolveSandboxMountTarget("owner-1", DIAGRAM_ACTIVATED, true))
        .thenReturn(Optional.of(mountTarget));

    FencedSandbox fenced = mock(FencedSandbox.class);
    when(fenced.allowInternet()).thenReturn(true);
    E2bRunSession freshSession = mock(E2bRunSession.class);
    when(freshSession.sandbox()).thenReturn(fenced);
    when(freshSession.isReused()).thenReturn(false);

    SandboxSkillProjector projector = new SandboxSkillProjector(skills);
    List<FrozenSkill> frozen = List.of(BUILTIN_UNPINNED, DIAGRAM_ACTIVATED, PINNED_NO_FILES);

    // 1. 冷启会话：不预挂未激活且未 pinned 的内置技能、跳过无附带文件技能、自动恢复已激活技能并 pruneStale=true。
    Set<String> mounted =
        projector.projectInitial(LEASE, freshSession, frozen, Set.of("diagram-design"), true);

    assertThat(mounted).containsExactly("diagram-design");
    verify(skills, never())
        .resolveSandboxMountTarget(eq("owner-1"), eq(BUILTIN_UNPINNED), anyBoolean());
    verify(skills, never())
        .resolveSandboxMountTarget(eq("owner-1"), eq(PINNED_NO_FILES), anyBoolean());
    verify(fenced).mountSkills(eq(List.of(mountTarget)), eq(Set.of("diagram-design")), eq(true));

    // 2. 热复用会话：pruneStale=false，不清理已有已激活目录。
    FencedSandbox reusedFenced = mock(FencedSandbox.class);
    when(reusedFenced.allowInternet()).thenReturn(true);
    E2bRunSession reusedSession = mock(E2bRunSession.class);
    when(reusedSession.sandbox()).thenReturn(reusedFenced);
    when(reusedSession.isReused()).thenReturn(true);

    projector.projectInitial(LEASE, reusedSession, frozen, Set.of("diagram-design"), false);

    verify(reusedFenced)
        .mountSkills(eq(List.of(mountTarget)), eq(Set.of("diagram-design")), eq(false));
  }

  @Test
  void sandboxPathFallbackMountsMissingFrozenSkillAndIgnoresTraversal() {
    DemandSandbox sandbox = mock(DemandSandbox.class);
    when(sandbox.ensureSkillMounted(anyString()))
        .thenReturn(Optional.of("/home/user/workspace/skills/diagram-design"));
    Toolkit toolkit = stubSandboxToolkit(raw -> ToolResultBlock.text("ok"));
    SandboxToolBindings.bind(
        toolkit,
        SandboxToolBindings.BindingConfig.builder()
            .sandbox(sandbox)
            .frozenSkills(List.of(DIAGRAM_ACTIVATED, PINNED_NO_FILES))
            .build());

    // 1. 直接在 execute 中引用冻结技能路径 -> 自动触发 ensureSkillMounted("diagram-design")。
    toolkit
        .getTool(AgentToolNames.EXECUTE)
        .callAsync(
            toolCall(
                "exec-1",
                AgentToolNames.EXECUTE,
                Map.of(
                    "command",
                    "python3 /home/user/workspace/skills/diagram-design/scripts/export_png.py")))
        .block();
    verify(sandbox, times(1)).ensureSkillMounted("diagram-design");

    // 2. 路径穿越与未冻结技能名必须被忽略，绝不触发挂载。
    toolkit
        .getTool(AgentToolNames.EXECUTE)
        .callAsync(
            toolCall(
                "exec-2",
                AgentToolNames.EXECUTE,
                Map.of("command", "cat /home/user/workspace/skills/../etc/passwd")))
        .block();
    toolkit
        .getTool(AgentToolNames.EXECUTE)
        .callAsync(
            toolCall(
                "exec-3",
                AgentToolNames.EXECUTE,
                Map.of(
                    "command", "cat /home/user/workspace/skills/diagram-design/../../etc/passwd")))
        .block();
    toolkit
        .getTool(AgentToolNames.EXECUTE)
        .callAsync(
            toolCall(
                "exec-4",
                AgentToolNames.EXECUTE,
                Map.of("command", "cat /home/user/workspace/skills/unfrozen-skill/run.py")))
        .block();
    toolkit
        .getTool(AgentToolNames.READ_FILE)
        .callAsync(
            toolCall(
                "read-1",
                AgentToolNames.READ_FILE,
                Map.of("path", "/home/user/workspace/skills/../etc/passwd")))
        .block();
    // 仅有第 1 次合法引用触发过挂载，其余 4 次非法或未冻结引用全部忽略。
    verify(sandbox, times(1)).ensureSkillMounted(anyString());
  }

  @Test
  void fourEditsInOneBatchTriggerSingleTurnEndCheckpoint() {
    AtomicInteger toolHookInvocations = new AtomicInteger();
    AtomicInteger turnCheckpoints = new AtomicInteger();
    Toolkit toolkit = stubSandboxToolkit(raw -> ToolResultBlock.text("edited"));
    SandboxToolBindings.bind(
        toolkit,
        SandboxToolBindings.BindingConfig.builder()
            .beforeSandboxIo(ignored -> toolHookInvocations.incrementAndGet())
            .build());

    // 1. 连续 4 次 edit_file 工具执行期 0 次 per-mutation checkpoint。
    for (int i = 0; i < 4; i++) {
      ToolResultBlock res =
          toolkit
              .getTool(AgentToolNames.EDIT_FILE)
              .callAsync(
                  toolCall(
                      "edit-" + i,
                      AgentToolNames.EDIT_FILE,
                      Map.of("path", "src/app.py", "old_text", "a", "new_text", "b")))
              .block();
      assertThat(res.getState()).isEqualTo(ToolResultState.SUCCESS);
    }
    assertThat(toolHookInvocations).hasValue(0);

    // 2. TaskExecutionMiddleware.onActing 在整批 4 次 edit_file 完成时统一触发 1 次增量 checkpoint。
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task-1")
            .admissionGoalRevision(1)
            .toolNames(Set.of(AgentToolNames.EDIT_FILE, AgentToolNames.READ_FILE))
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .skills(List.of())
            .sandboxEnabled(true)
            .executionInputs(ExecutionInputs.empty())
            .build();
    ExecutionPolicySnapshot policy =
        ExecutionPolicySnapshot.builder()
            .ownerId("owner-1")
            .taskId("task-1")
            .budgetEpoch(1)
            .limits(ExecutionLimits.defaults())
            .modelId("m")
            .modelVersion("v")
            .initialOptions(ModelExecutionOptions.defaults())
            .build();
    TaskExecutionMiddleware middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            LEASE,
            policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    middleware.onSandboxBatchComplete(turnCheckpoints::incrementAndGet);

    List<ToolUseBlock> fourEdits =
        List.of(
            ToolUseBlock.builder().id("e1").name(AgentToolNames.EDIT_FILE).input(Map.of()).build(),
            ToolUseBlock.builder().id("e2").name(AgentToolNames.EDIT_FILE).input(Map.of()).build(),
            ToolUseBlock.builder().id("e3").name(AgentToolNames.EDIT_FILE).input(Map.of()).build(),
            ToolUseBlock.builder().id("e4").name(AgentToolNames.EDIT_FILE).input(Map.of()).build());
    middleware
        .onActing(null, RuntimeContext.empty(), new ActingInput(fourEdits), ignored -> Flux.empty())
        .blockLast();

    assertThat(turnCheckpoints).hasValue(1);
  }

  @Test
  void readFileDownscalesImageAndTruncatesText() throws Exception {
    BufferedImage img = new BufferedImage(2000, 1000, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = img.createGraphics();
    try {
      g.setColor(Color.WHITE);
      g.fillRect(0, 0, 2000, 1000);
      g.setColor(new Color(30, 100, 220));
      g.fillRoundRect(100, 100, 1800, 800, 40, 40);
    } finally {
      g.dispose();
    }
    ByteArrayOutputStream pngOut = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", pngOut)).isTrue();
    byte[] rawPng = pngOut.toByteArray();

    DemandSandbox sandbox = mock(DemandSandbox.class);
    when(sandbox.downloadFile("outputs/diagram.png")).thenReturn(rawPng);

    String longText = "中文日志输出行测试🚀\n".repeat(1200);
    assertThat(longText.getBytes(StandardCharsets.UTF_8).length).isGreaterThan(30 * 1024);

    Toolkit toolkit = stubSandboxToolkit(raw -> ToolResultBlock.text(longText));
    SandboxToolBindings.bind(
        toolkit,
        SandboxToolBindings.BindingConfig.builder()
            .sandbox(sandbox)
            .visionSupported(() -> true)
            .build());

    // 1. 读 PNG 图片：经 ImageDownscaler 缩放并返回内联 ImageBlock（<= 1280px, <= 150 KB）。
    ToolResultBlock imageResult =
        toolkit
            .getTool(AgentToolNames.READ_FILE)
            .callAsync(
                toolCall(
                    "read-img", AgentToolNames.READ_FILE, Map.of("path", "outputs/diagram.png")))
            .block();
    assertThat(imageResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    assertThat(imageResult.getOutput()).anyMatch(ImageBlock.class::isInstance);
    String metaText =
        imageResult.getOutput().stream()
            .filter(TextBlock.class::isInstance)
            .map(block -> ((TextBlock) block).getText())
            .findFirst()
            .orElse("");
    assertThat(metaText).contains("\"width\":1280", "\"height\":640", "\"visionAttached\":true");
    assertThat(
            imageResult.getOutput().stream()
                .filter(ImageBlock.class::isInstance)
                .map(ImageBlock.class::cast)
                .findFirst())
        .isPresent()
        .get()
        .satisfies(
            block -> {
              assertThat(block.getSource())
                  .isInstanceOf(io.agentscope.core.message.Base64Source.class);
              var src = (io.agentscope.core.message.Base64Source) block.getSource();
              byte[] decoded = java.util.Base64.getDecoder().decode(src.getData());
              assertThat(decoded.length).isLessThanOrEqualTo(ImageDownscaler.TARGET_MAX_BYTES);
            });

    // 2. 读 30 KiB 文本：按 16 KiB UTF-8 安全截断分页且无乱码。
    ToolResultBlock textResult =
        toolkit
            .getTool(AgentToolNames.READ_FILE)
            .callAsync(
                toolCall(
                    "read-txt", AgentToolNames.READ_FILE, Map.of("path", "outputs/report.log")))
            .block();
    assertThat(textResult.getState()).isEqualTo(ToolResultState.SUCCESS);
    String boundedText = ((TextBlock) textResult.getOutput().getFirst()).getText();
    assertThat(boundedText).doesNotContain("\uFFFD");
    assertThat(boundedText).contains("nextOffset");
    assertThat(boundedText.getBytes(StandardCharsets.UTF_8).length)
        .isLessThanOrEqualTo(BoundedToolOutput.MAX_READ_BYTES + 512);
  }

  private static Toolkit stubSandboxToolkit(
      java.util.function.Function<ToolCallParam, ToolResultBlock> responder) {
    Toolkit toolkit = new Toolkit();
    for (String name : AgentToolNames.SANDBOX_FILESYSTEM_NAMES) {
      ToolBase.Builder def =
          ToolBase.builder()
              .name(name)
              .description("stub " + name)
              .inputSchema(Map.of("type", "object", "properties", Map.of()))
              .readOnly(AgentToolNames.READ_FILE.equals(name));
      toolkit.registerTool(
          new ToolBase(def) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
              return Mono.just(
                  responder
                      .apply(param)
                      .withState(ToolResultState.SUCCESS)
                      .withIdAndName(param.getToolUseBlock().getId(), name));
            }
          });
    }
    return toolkit;
  }

  private static ToolCallParam toolCall(String id, String name, Map<String, Object> input) {
    ToolUseBlock use = ToolUseBlock.builder().id(id).name(name).input(input).build();
    return ToolCallParam.builder().toolUseBlock(use).input(input).build();
  }
}
