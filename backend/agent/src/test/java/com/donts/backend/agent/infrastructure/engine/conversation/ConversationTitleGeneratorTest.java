package com.donts.backend.agent.infrastructure.engine.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.port.ConversationAutoTitleStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;

class ConversationTitleGeneratorTest {
  private static final String OWNER = "owner-1";
  private static final String CONVERSATION = "conv-1";
  private static final String TASK = "task-1";

  private final ConversationAutoTitleStore titleStore = mock(ConversationAutoTitleStore.class);
  private final TaskModelSelectionStore selections = mock(TaskModelSelectionStore.class);
  private final ModelProfiles profiles = mock(ModelProfiles.class);
  private final AgentModelFactory factory = mock(AgentModelFactory.class);
  private final Model model = mock(Model.class);
  private final AgentModelGate gate = new AgentModelGate();

  private ConversationTitleGenerator syncGenerator() {
    return new ConversationTitleGenerator(
        titleStore, selections, profiles, factory, gate, AgentTracer.noop(), Runnable::run);
  }

  private ModelSelection bindModel(
      String apiStyle, String modelName, List<String> effectiveEfforts) {
    ModelSelection selection = new ModelSelection("personal", "profile-1", "v1", 1L, 1L);
    when(selections.current(OWNER, CONVERSATION))
        .thenReturn(Optional.of(new ConversationModelSelection(1L, selection)));
    when(profiles.resolveForDispatch(OWNER, selection))
        .thenReturn(new ModelView("profile-1", "主力模型", "v1", true, apiStyle));
    when(profiles.optionsForDispatch(OWNER, selection))
        .thenReturn(new ModelExecutionOptions("high", 8192, 180));
    ModelProfileView profile =
        ModelProfileView.builder()
            .id("profile-1")
            .revision(1L)
            .configurationVersionId("v1")
            .name("主力模型")
            .modelName(modelName)
            .enabled(true)
            .options(new ModelExecutionOptions("high", 8192, 180))
            .effectiveSupportedEfforts(effectiveEfforts)
            .build();
    when(profiles.findProfile(OWNER, selection)).thenReturn(Optional.of(profile));
    when(factory.create(eq(OWNER), eq("v1"), any())).thenReturn(model);
    return selection;
  }

  private static ChatResponse textChunk(String text, String finish) {
    return new ChatResponse(
        "resp-1", List.of(TextBlock.builder().text(text).build()), null, Map.of(), finish);
  }

  @Test
  void happyPathGeneratesSanitizesAndPersistsTitleWithLowThinkingAndBoundedPrompt() {
    when(titleStore.isEligibleForAutoTitle(OWNER, CONVERSATION)).thenReturn(true);
    when(titleStore.applyAutoTitle(OWNER, CONVERSATION, TASK, "优化 PostgreSQL 查询索引"))
        .thenReturn(true);
    bindModel("gemini", "gemini-2.5-flash", List.of("none", "low", "medium", "high"));

    ArgumentCaptor<List<Msg>> messagesCaptor = ArgumentCaptor.captor();
    when(model.stream(messagesCaptor.capture(), eq(List.of()), isNull()))
        .thenReturn(
            Flux.just(
                textChunk("标题：「优化 PostgreSQL ", null), textChunk("查询索引。」\n多余说明", "completed")));

    String longPrompt = "问".repeat(900);
    String longAnswer = "答".repeat(700);
    syncGenerator().scheduleIfEligible(OWNER, CONVERSATION, TASK, longPrompt, longAnswer);

    ArgumentCaptor<ModelExecutionOptions> optionsCaptor = ArgumentCaptor.captor();
    verify(factory).create(eq(OWNER), eq("v1"), optionsCaptor.capture());
    assertThat(optionsCaptor.getValue().reasoningEffort()).isEqualTo("none");
    assertThat(optionsCaptor.getValue().maxOutputTokens()).isEqualTo(1024);
    assertThat(optionsCaptor.getValue().requestTimeoutSeconds()).isEqualTo(30);

    List<Msg> sent = messagesCaptor.getValue();
    assertThat(sent).extracting(Msg::getRole).containsExactly(MsgRole.SYSTEM, MsgRole.USER);
    String userText = sent.getLast().getTextContent();
    assertThat(userText).contains("问".repeat(600)).doesNotContain("问".repeat(601));
    assertThat(userText).contains("答".repeat(400)).doesNotContain("答".repeat(401));
    assertThat(userText).doesNotContain(OWNER, CONVERSATION, TASK);

    verify(titleStore).applyAutoTitle(OWNER, CONVERSATION, TASK, "优化 PostgreSQL 查询索引");
  }

  @Test
  void capsMaxOutputTokensAtMinOf1024AndConfiguredLimitAndStripsVisualPrefix() {
    when(titleStore.isEligibleForAutoTitle(OWNER, CONVERSATION)).thenReturn(true);
    when(titleStore.applyAutoTitle(OWNER, CONVERSATION, TASK, "DeepSeek 与 MiniMax 对比"))
        .thenReturn(true);
    ModelSelection selection = bindModel("gemini", "gemini-2.5-pro", List.of("low", "high"));
    when(profiles.optionsForDispatch(OWNER, selection))
        .thenReturn(new ModelExecutionOptions("high", 512, 180));

    ArgumentCaptor<List<Msg>> messagesCaptor = ArgumentCaptor.captor();
    when(model.stream(messagesCaptor.capture(), eq(List.of()), isNull()))
        .thenReturn(Flux.just(textChunk("DeepSeek 与 MiniMax 对比", "completed")));

    syncGenerator()
        .scheduleIfEligible(
            OWNER,
            CONVERSATION,
            TASK,
            "请使用核心指标卡（dontskb-metrics）提炼总览：对比一下DeepSeek 1017和 miniMax h4",
            "核心结论如下");

    ArgumentCaptor<ModelExecutionOptions> optionsCaptor = ArgumentCaptor.captor();
    verify(factory).create(eq(OWNER), eq("v1"), optionsCaptor.capture());
    assertThat(optionsCaptor.getValue().maxOutputTokens()).isEqualTo(512);
    assertThat(messagesCaptor.getValue().getLast().getTextContent())
        .contains("对比一下DeepSeek 1017和 miniMax h4")
        .doesNotContain("dontskb-metrics");
    verify(titleStore).applyAutoTitle(OWNER, CONVERSATION, TASK, "DeepSeek 与 MiniMax 对比");
  }

  @Test
  void skipsWhenConversationIsIneligibleSuchAsForkedManuallyRenamedOrAlreadyTitled() {
    when(titleStore.isEligibleForAutoTitle(OWNER, CONVERSATION)).thenReturn(false);

    syncGenerator().scheduleIfEligible(OWNER, CONVERSATION, TASK, "用户问题", "助手回答");

    verify(titleStore).isEligibleForAutoTitle(OWNER, CONVERSATION);
    verify(titleStore, never()).applyAutoTitle(any(), any(), any(), any());
    verifyNoInteractions(selections, profiles, factory, model);
  }

  @Test
  void usesNullReasoningEffortForNonReasoningModels() {
    when(titleStore.isEligibleForAutoTitle(OWNER, CONVERSATION)).thenReturn(true);
    bindModel("responses", "gpt-4o", List.of());
    when(model.stream(anyList(), eq(List.of()), isNull()))
        .thenReturn(Flux.just(textChunk("Fix Login Flow", "completed")));

    syncGenerator().scheduleIfEligible(OWNER, CONVERSATION, TASK, "Fix login bug", "Done");

    ArgumentCaptor<ModelExecutionOptions> optionsCaptor = ArgumentCaptor.captor();
    verify(factory).create(eq(OWNER), eq("v1"), optionsCaptor.capture());
    assertThat(optionsCaptor.getValue().reasoningEffort()).isNull();
    verify(titleStore).applyAutoTitle(OWNER, CONVERSATION, TASK, "Fix Login Flow");
  }

  @Test
  void silentlyIgnoresModelErrorsAndInvalidOrToolCallOutputs() {
    when(titleStore.isEligibleForAutoTitle(OWNER, CONVERSATION)).thenReturn(true);
    bindModel("responses", "gpt-5.2", List.of("low", "medium", "high"));

    when(model.stream(anyList(), eq(List.of()), isNull()))
        .thenReturn(
            Flux.error(new IllegalStateException("upstream 503")),
            Flux.just(textChunk("a", "completed")),
            Flux.just(
                new ChatResponse(
                    "resp-tool",
                    List.of(
                        ToolUseBlock.builder()
                            .id("call-1")
                            .name("unexpected_tool")
                            .input(Map.of())
                            .build()),
                    null,
                    Map.of(),
                    "completed")));

    ConversationTitleGenerator generator = syncGenerator();
    generator.scheduleIfEligible(OWNER, CONVERSATION, TASK, "问题一", "回答一");
    generator.scheduleIfEligible(OWNER, CONVERSATION, TASK, "问题二", "回答二");
    generator.scheduleIfEligible(OWNER, CONVERSATION, TASK, "问题三", "回答三");

    verify(titleStore, never()).applyAutoTitle(any(), any(), any(), any());
  }

  @Test
  void deduplicatesConcurrentTriggersForTheSameConversation() throws Exception {
    when(titleStore.isEligibleForAutoTitle(OWNER, CONVERSATION)).thenReturn(true);
    bindModel("responses", "gpt-5.2", List.of("low", "medium", "high"));

    CountDownLatch started = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    CountDownLatch finished = new CountDownLatch(1);

    when(model.stream(anyList(), eq(List.of()), isNull()))
        .thenAnswer(
            invocation -> {
              started.countDown();
              release.await(3, TimeUnit.SECONDS);
              return Flux.just(textChunk("并发去重标题", "completed"));
            });
    when(titleStore.applyAutoTitle(OWNER, CONVERSATION, TASK, "并发去重标题"))
        .thenAnswer(
            invocation -> {
              finished.countDown();
              return true;
            });

    ConversationTitleGenerator asyncGenerator =
        new ConversationTitleGenerator(
            titleStore, selections, profiles, factory, gate, AgentTracer.noop());

    asyncGenerator.scheduleIfEligible(OWNER, CONVERSATION, TASK, "首次触发", "答复");
    assertThat(started.await(3, TimeUnit.SECONDS)).isTrue();

    // 在途期间对同一会话再次触发应直接去重忽略。
    asyncGenerator.scheduleIfEligible(OWNER, CONVERSATION, TASK, "重复触发", "答复");
    release.countDown();

    assertThat(finished.await(3, TimeUnit.SECONDS)).isTrue();
    verify(model, times(1)).stream(anyList(), eq(List.of()), isNull());
    verify(titleStore, times(1)).applyAutoTitle(OWNER, CONVERSATION, TASK, "并发去重标题");
  }
}
