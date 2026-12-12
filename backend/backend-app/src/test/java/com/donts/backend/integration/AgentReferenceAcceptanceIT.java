package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.dto.DocumentWriteCommand;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.CitationHandleResolver;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.ConversationMessageService;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.SearchCandidate;
import com.donts.backend.agent.application.conversation.dto.SentReference;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.systemtools.WorkspaceToolHandler;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.context.OutputInputMessages;
import com.donts.backend.agent.infrastructure.engine.research.UnifiedSearchTool;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.application.CaptureCommandService;
import com.donts.backend.capture.domain.model.CapturePatch;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.capture.workers.enabled=false"
    })
class AgentReferenceAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired ConversationMessageService messages;
  @Autowired ConversationStore conversations;
  @Autowired OpenReference references;
  @Autowired UnifiedSearchTool search;
  @Autowired WorkspaceToolHandler workspace;
  @Autowired ConversationDocumentReads documentReads;
  @Autowired CitationHandleResolver citationHandles;
  @Autowired KnowledgeApi knowledge;
  @Autowired CaptureAgentApi captures;
  @Autowired CaptureCommandService captureCommands;
  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired KnowledgeMaterials materials;
  @Autowired com.donts.backend.agent.application.execution.TaskDelivery delivery;
  @Autowired TaskStore tasks;
  @Autowired TaskMaterialStore taskMaterials;
  @Autowired WorkspaceOutputStore outputs;
  @Autowired OutputInputMessages modelInputs;
  @Autowired DocumentAuthoringService authoring;
  @Autowired JdbcTemplate jdbc;
  @MockitoSpyBean ExecutionIdentity executionIdentity;
  @MockitoBean AssetApi assets;

  String owner;
  String conversation;
  SessionReference session;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptanceIT.environment(registry);
  }

  @BeforeEach
  void account() {
    owner = identity.initialize("ref-" + id().substring(0, 12), "ref-test-password-2026").id();
    session = AgentPersistenceAcceptanceIT.activeSession(owner);
    doReturn(session).when(executionIdentity).capture();
    PersonalModelFixture.select(modelProviders, profiles, owner);
    conversation = conversations.createConversation(session, id(), null, null).id();
  }

  @Test
  void searchIssuesStableScopedHandlesWithoutConferringCitationEvidence() {
    var article = createArticle("检索分层", "文章正文");
    var command =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("核对分层")
            .build();
    messages.postMessage(command);
    var lease = tasks.claim().orElseThrow();
    try {
      var input = search.inputSchema(false).decode(Map.of("query", "检索分层"));
      var call =
          ToolCall.builder().lease(lease).callId(id()).toolName("search").inputHash("hash").build();
      var hits =
          ((ToolOutcome.Succeeded<List<SearchCandidate>>) search.invoke(input, call)).value();
      assertThat(hits).extracting(SearchCandidate::handle).containsExactly("d1");
      assertThat(
              ((ToolOutcome.Succeeded<List<SearchCandidate>>) search.invoke(input, call)).value())
          .isEqualTo(hits);
      var args =
          workspace
              .inputSchema(true)
              .decode(Map.of("action", "references_list", "refType", "document"));
      var recent =
          (ToolOutcome.Succeeded<Object>)
              workspace.invoke(
                  args,
                  ToolCall.builder()
                      .lease(lease)
                      .callId(id())
                      .toolName("workspace")
                      .inputHash("browse")
                      .build());
      assertThat(recent.value().toString())
          .contains("d1", article.title())
          .doesNotContain(article.id());
      assertThat(documentReads.resolve(lease, "d1"))
          .contains(new DocumentRef(article.id(), article.revision()));
      assertThat(documentReads.resolve(lease.toBuilder().conversationId(id()).build(), "d1"))
          .isEmpty();
      assertThat(documentReads.resolve(lease.toBuilder().ownerId(id()).build(), "d1")).isEmpty();
      var resolve = citationHandles.liveResolver(lease);
      assertThat(resolve.apply("d1")).isNull();
      assertThat(references.open(lease, "d1", 0, 100).content()).contains("文章正文");
      assertThat(resolve.apply("d1")).isNotBlank();
      knowledge.saveDocument(owner, article.id(), 1, "检索分层", content("更新后正文"));
      var knowledgeOnly =
          search.inputSchema(false).decode(Map.of("query", "检索分层", "scope", "knowledge"));
      var updated =
          ((ToolOutcome.Succeeded<List<SearchCandidate>>) search.invoke(knowledgeOnly, call))
              .value();
      assertThat(updated).extracting(SearchCandidate::handle).containsExactly("d2");
      assertThat(resolve.apply("d2")).isNull();
    } finally {
      tasks.finish(lease, null, "acceptance_finished");
    }
  }

  @Test
  void targetAndContextFreezeAndOpenTheSelectedArticleRevision() {
    var target = createArticle("目标原题", "目标原正文");
    var context = createArticle("上下文原题", "上下文原正文");
    knowledge.saveDocument(owner, target.id(), 1, "目标新题", content("目标新正文"));
    knowledge.saveDocument(owner, context.id(), 1, "上下文新题", content("上下文新正文"));

    var targetRef = new DocumentRef(target.id(), 1);
    var contextRef = new DocumentRef(context.id(), 1);
    var request =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("继续整理选中的修订")
            .action(ConversationMessageAction.NEW_TASK)
            .targetRef(targetRef)
            .contextRefs(List.of(contextRef))
            .build();
    var accepted = messages.postMessage(request);
    var expected =
        List.of(
            new SentReference("context", contextRef, "上下文原题", "r1"),
            new SentReference("edit_target", targetRef, "目标原题", "r1"));
    assertThat(accepted.userMessage().sentReferences()).isEqualTo(expected);
    assertThat(messages.postMessage(request).userMessage().sentReferences()).isEqualTo(expected);
    assertThat(conversations.snapshot(owner, conversation).messages().getFirst().sentReferences())
        .isEqualTo(expected);
    assertThat(
            jdbc.queryForObject(
                "SELECT payload#>>'{message,sentReferences,0,ref,refType}' FROM agent_events WHERE conversation_id=? AND kind='message'",
                String.class,
                conversation))
        .isEqualTo("document");
    var task = accepted.task();
    assertThat(task.usedSources()).isEmpty();
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    try {
      assertThat(task.sourceRef().ref()).isEqualTo(targetRef);
      assertThat(task.sourceRef().title()).isEqualTo("目标原题");
      assertThat(task.materials()).hasSize(2).allMatch(material -> material.revision() == 1);
      var targetMaterial =
          task.materials().stream()
              .filter(m -> m.documentId().equals(target.id()))
              .findFirst()
              .orElseThrow();
      assertThat(taskMaterials.readMaterial(owner, task.id(), targetMaterial.id()).body())
          .contains("目标原正文");

      var document = references.search(lease, "上下文原题", WorkRefType.DOCUMENT, 10);
      assertThat(document)
          .singleElement()
          .satisfies(
              match -> {
                var opened = references.open(lease, match.handle(), 0, 1000);
                assertThat(opened.ref()).isEqualTo(contextRef);
                assertThat(opened.versionLabel()).isEqualTo("r1");
                assertThat(opened.content()).contains("上下文原正文");
              });
    } finally {
      tasks.finish(lease, null, "acceptance_finished");
    }
  }

  @Test
  void finalAnswerSourcesRequireBothSameRevisionReadAndAMarkdownCitation() {
    var article = createArticle("冻结版本", "正文");
    var command =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("整理材料")
            .contextRefs(List.of(new DocumentRef(article.id(), 1)))
            .build();
    var source = messages.postMessage(command).task();
    var oldLease = tasks.claim().orElseThrow();
    var prior = materials.read(oldLease, article.id(), 0).material();
    tasks.finish(oldLease, null, "acceptance_finished");

    var next = messages.postMessage(command.toBuilder().operationId(id()).build()).task();
    var lease = tasks.claim().orElseThrow();
    var own = materials.read(lease, article.id(), 0).material();
    var cross = new MaterialRef(source.id(), prior.id(), prior.sha256());
    String answer =
        "[引用旧版](dontskb-material:" + prior.id() + ") 与代码示例 `dontskb-material:" + own.id() + "`";
    var input = tasks.loadRunInput(lease);
    var missing = delivery.assessProgress(input, answer);
    assertThat(missing.discardCandidate()).isTrue();
    assertThat(missing.retryInstruction()).contains(prior.id()).doesNotContain(own.id());
    var handle =
        references.search(lease, "冻结版本", WorkRefType.MATERIAL, 20).stream()
            .filter(
                match ->
                    match.ref() instanceof MaterialRef ref && ref.materialId().equals(prior.id()))
            .findFirst()
            .orElseThrow()
            .handle();
    assertThat(references.open(lease, handle, 0, 100).ref()).isEqualTo(cross);
    assertThat(delivery.assessProgress(input, answer).discardCandidate()).isFalse();
    var report =
        delivery.assess(
            tasks.loadRunInput(lease),
            new com.donts.backend.agent.application.execution.dto.EngineRunResult.Completed(
                answer, List.of()));
    tasks.finish(lease, report, null);
    var result =
        conversations.snapshot(owner, conversation).tasks().stream()
            .filter(t -> t.id().equals(next.id()))
            .findFirst()
            .orElseThrow();
    assertThat(result.usedSources())
        .singleElement()
        .satisfies(
            used -> {
              assertThat(used.sourceTaskId()).isEqualTo(source.id());
              assertThat(used.material().id()).isEqualTo(prior.id());
            });
    assertThat(taskMaterials.readMaterialIds(owner, next.id(), lease.goalRevision() + 1)).isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT payload#>>'{task,usedSources,0,sourceTaskId}' FROM agent_events WHERE task_id=? AND kind='result' ORDER BY sequence DESC LIMIT 1",
                String.class,
                next.id()))
        .isEqualTo(source.id());
  }

  @Test
  void rejectsAnExplicitCaptureRevisionThatNoLongerExists() {
    var capture = captures.createNote(owner, id(), new CaptureAgentApi.Note("旧卡片", "卡片正文"));
    captureCommands.patch(
        owner, capture.id(), new CapturePatch(true, "新卡片", null, null, capture.revision()));
    var request =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("整理我的卡片")
            .action(ConversationMessageAction.NEW_TASK)
            .contextRefs(List.of(new CaptureRef(capture.id(), capture.revision())))
            .build();
    assertThatThrownBy(() -> messages.postMessage(request))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.REVISION_CONFLICT));
    assertThat(conversations.snapshot(owner, conversation).tasks()).isEmpty();
  }

  @Test
  void searchOpensOldReferencesAndFindsNewMaterialsAndOutputsWithinTheConversation() {
    var article = createArticle("陈年回顾", "旧文仍可读");
    var oldRef = new DocumentRef(article.id(), 1);
    var oldSummary =
        WorkRefSummary.builder().ref(oldRef).title(article.title()).versionLabel("r1").build();
    conversations.upsertReference(owner, conversation, oldSummary);
    var updated = knowledge.saveDocument(owner, article.id(), 1, "近期回顾", content("新版正文"));
    var newSummary =
        WorkRefSummary.builder()
            .ref(new DocumentRef(article.id(), 2))
            .title(updated.title())
            .versionLabel("r2")
            .build();
    conversations.upsertReference(owner, conversation, newSummary);
    for (int i = 0; i < 205; i++) {
      var filler = WorkRefSummary.builder().ref(new TaskRef(id(), 1)).title("后续会话引用").build();
      conversations.upsertReference(owner, conversation, filler);
    }

    var command =
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(id())
            .goal("查找历史对象")
            .build();
    var task = tasks.enqueue(command);
    var lease = tasks.claim().orElseThrow();
    assertThat(lease.taskId()).isEqualTo(task.id());
    try {
      var articleMatch =
          references.search(lease, article.title(), WorkRefType.DOCUMENT, 10).getFirst();
      assertThat(references.open(lease, articleMatch.handle(), 0, 1000).content())
          .contains("旧文仍可读");
      String otherConversation = conversations.createConversation(session, id(), null, null).id();
      var otherLease = lease.toBuilder().taskId(id()).conversationId(otherConversation).build();
      assertThatThrownBy(() -> references.open(otherLease, articleMatch.handle(), 0, 1000))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
      var foreignLease = lease.toBuilder().taskId(id()).ownerId(id()).build();
      assertThatThrownBy(() -> references.open(foreignLease, articleMatch.handle(), 0, 1000))
          .isInstanceOfSatisfying(
              BusinessException.class,
              error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));

      var material = materials.external(lease, id(), "mcp:ref-test", "可检索材料", "冻结材料正文");
      var materialMatch = references.search(lease, "可检索材料", WorkRefType.MATERIAL, 10);
      assertThat(materialMatch)
          .singleElement()
          .satisfies(
              match -> {
                assertThat(match.ref()).isInstanceOf(MaterialRef.class);
                assertThat(references.open(lease, match.handle(), 0, 1000).content())
                    .isEqualTo("冻结材料正文");
              });

      var output = storeOutput(task.id(), lease.goalRevision());
      var expectedOutput =
          new OutputRef(task.id(), output.id(), 2, output.sha256(), output.relativePath());
      when(assets.read(owner, output.assetId()))
          .thenReturn(new AssetApi.AssetDownload(null, "成品正文".getBytes(StandardCharsets.UTF_8)));
      assertThat(references.search(lease, output.fileName(), WorkRefType.OUTPUT, 10))
          .singleElement()
          .satisfies(
              match -> {
                assertThat(match.ref()).isEqualTo(expectedOutput);
                assertThat(references.open(lease, match.handle(), 0, 1000).content())
                    .isEqualTo("成品正文");
              });
      assertThat(references.search(otherLease, output.fileName(), WorkRefType.OUTPUT, 10))
          .isEmpty();
    } finally {
      tasks.finish(lease, null, "acceptance_finished");
    }
  }

  @Test
  void selectedImageAndHtmlEnterTheTaskAndModelWithoutOpeningASandbox() throws Exception {
    var source =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(id())
                .goal("生成两个文件")
                .build());
    var oldLease = tasks.claim().orElseThrow();
    ByteArrayOutputStream imageData = new ByteArrayOutputStream();
    assertThat(
            ImageIO.write(new BufferedImage(10, 15, BufferedImage.TYPE_INT_RGB), "png", imageData))
        .isTrue();
    byte[] pixels = imageData.toByteArray();
    var picture = storeOutput(source.id(), 1, "diagram.png", "image/png", pixels);
    var html =
        storeOutput(
            source.id(),
            1,
            "diagram.html",
            "text/html",
            "<h1>并行推理流程</h1><script>fixtureMarkupOnly()</script><p>批处理与缓存策略</p>"
                .getBytes(StandardCharsets.UTF_8));
    var imageRef = outputRef(source.id(), picture);
    var htmlRef = outputRef(source.id(), html);
    tasks.finish(oldLease, null, "acceptance_finished");

    var imageMetadata = assets.read(owner, picture.assetId()).metadata();
    var htmlMetadata = assets.read(owner, html.assetId()).metadata();
    var inputIds = List.of(picture.assetId(), html.assetId()).stream().sorted().toList();
    when(assets.listOwned(owner, inputIds)).thenReturn(List.of(imageMetadata, htmlMetadata));
    when(assets.requireOwned(owner, inputIds))
        .thenReturn(Map.of(picture.assetId(), imageMetadata, html.assetId(), htmlMetadata));
    var command =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("整理成一篇待审文章")
            .contextRefs(List.of(imageRef, htmlRef))
            .documentDraft(new DocumentDraftRequest("create", null, null))
            .build();
    var acceptance = messages.postMessage(command);
    assertThat(acceptance.userMessage().references()).containsExactly(imageRef, htmlRef);
    assertThat(acceptance.task().parentTaskId()).isNull();
    assertThat(acceptance.task().inputAssets())
        .extracting(a -> a.assetId())
        .containsExactlyInAnyOrder(picture.assetId(), html.assetId());
    assertThat(messages.postMessage(command).task().id()).isEqualTo(acceptance.task().id());

    var lease = tasks.claim().orElseThrow();
    try {
      var input = tasks.loadRunInput(lease);
      assertThat(input.capabilities().inputOutputs()).containsExactly(imageRef, htmlRef);
      assertThat(input.capabilities().sandboxEnabled()).isFalse();
      assertThat(input.deliveryRequirements())
          .singleElement()
          .isInstanceOf(CreateDocumentRequirement.class);
      var requestData = modelInputs.load(lease, input.capabilities().inputOutputs());
      assertThat(requestData).hasSize(1);
      assertThat(requestData.getFirst().getTextContent())
          .contains("diagram.png", "diagram.html", "并行推理流程", "批处理与缓存策略")
          .doesNotContain("fixtureMarkupOnly");
      assertThat(requestData.getFirst().getContent())
          .filteredOn(ImageBlock.class::isInstance)
          .singleElement()
          .satisfies(
              block ->
                  assertThat(((Base64Source) ((ImageBlock) block).getSource()).getData())
                      .isEqualTo(Base64.getEncoder().encodeToString(pixels)));
      var match = references.search(lease, picture.fileName(), WorkRefType.OUTPUT, 10).getFirst();
      var opened = references.open(lease, match.handle(), 0, 1000);
      assertThat(opened.image().bytes()).containsExactly(pixels);
      assertThat(com.donts.backend.common.json.JsonUtils.toJson(opened))
          .doesNotContain(Base64.getEncoder().encodeToString(pixels));
    } finally {
      tasks.finish(lease, null, "acceptance_finished");
    }
  }

  @Test
  void insertDraftFreezesOnlyTheChosenRevisionAndRejectsAnExpiredTargetAtAdmission() {
    var target = createArticle("原题", "原文");
    var current = knowledge.saveDocument(owner, target.id(), 1, "新题", content("已保存正文"));
    var command =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("追加说明")
            .documentDraft(new DocumentDraftRequest("insert", current.id(), 1L))
            .build();
    assertThatThrownBy(() -> messages.postMessage(command))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.DOCUMENT_REVISION_CONFLICT));
    assertThat(conversations.snapshot(owner, conversation).messages()).isEmpty();
    var request =
        command.toBuilder()
            .documentDraft(new DocumentDraftRequest("insert", current.id(), current.revision()))
            .build();
    var posted = messages.postMessage(request);
    assertThat(posted.userMessage().sentReferences())
        .containsExactly(
            new SentReference(
                "edit_target",
                new DocumentRef(current.id(), current.revision()),
                current.title(),
                "r" + current.revision()));
    assertThat(posted.userMessage().references())
        .containsExactly(new DocumentRef(current.id(), current.revision()));
    var lease = tasks.claim().orElseThrow();
    try {
      assertThat(tasks.loadRunInput(lease).deliveryRequirements())
          .singleElement()
          .isInstanceOfSatisfying(
              EditRequirement.class,
              draft -> {
                assertThat(draft.documentId()).isEqualTo(current.id());
                assertThat(draft.baseRevision()).isEqualTo(current.revision());
              });
      var scopedCommand =
          DocumentWriteCommand.builder()
              .title("另起文章")
              .markdown("不应允许新建")
              .draftScope(new DocumentDraftRequest("insert", current.id(), current.revision()))
              .build();
      var rejected = authoring.write(lease, id(), scopedCommand, ApprovalMode.DEFAULT, null);
      assertThat(rejected)
          .isInstanceOfSatisfying(
              DocumentWriteResult.Rejected.class,
              failure -> assertThat(failure.code()).isEqualTo("document_draft_scope"));
      assertThat(knowledge.readSnapshot(owner, current.id()).revision())
          .isEqualTo(current.revision());
    } finally {
      tasks.finish(lease, null, "acceptance_finished");
    }
  }

  @Test
  void stableShortHandlesOpenSameTurnMaterialsCanonicalizeCitationsAndCompileDocumentUrls() {
    var firstCommand =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("阅读外部网页")
            .build();
    var firstTask = messages.postMessage(firstCommand).task();
    var lease = tasks.claim().orElseThrow();
    String materialId = id();
    String sourceUrl = "https://openai.com/index/inside-the-codex-sandbox/";
    var card =
        com.donts.backend.agent.application.material.MaterialCards.webPage(
            sourceUrl, "Codex 沙箱机制详解正文", "openai.com", List.of());
    var saved =
        materials.webpage(
            lease,
            materialId,
            "tavily:extract:" + sourceUrl,
            "深入了解 Codex 沙箱",
            "Codex 沙箱机制详解正文",
            card);

    String handle =
        conversations
            .findReferenceHandle(
                owner,
                conversation,
                WorkRefType.MATERIAL.getCode(),
                lease.taskId() + ":" + saved.metadata().id())
            .orElseThrow();
    assertThat(handle).isEqualTo("m1");

    // 1. 本轮刚冻结的材料可立即凭短句柄或 dontskb-material:<handle> 通过 OpenReference 打开。
    var openedByHandle = references.open(lease, handle, 0, 100);
    assertThat(openedByHandle.handle()).isEqualTo("m1");
    assertThat(openedByHandle.content()).contains("Codex 沙箱机制详解正文");
    assertThat(references.open(lease, "dontskb-material:" + handle, 0, 100).content())
        .contains("Codex 沙箱机制详解正文");

    // 2. 文档编译可直接将 [标题](dontskb-material:m1) 解析为原始 sourceUrl。
    var writeCommand =
        DocumentWriteCommand.builder()
            .title("Codex 笔记")
            .markdown("详见 [Codex 沙箱](dontskb-material:" + handle + ")。")
            .build();
    var writeResult = authoring.write(lease, id(), writeCommand, ApprovalMode.BYPASS, null);
    assertThat(writeResult).isInstanceOf(DocumentWriteResult.Applied.class);
    var createdId = ((DocumentWriteResult.Applied) writeResult).documentId();
    var rendered = knowledge.renderMarkdown(knowledge.readSnapshot(owner, createdId).content());
    assertThat(rendered.markdown()).contains(sourceUrl).doesNotContain("dontskb-material:");

    // 3. 聊天答复使用短句柄引用，由服务端边界规范化为权威 UUID 并正确归集 usedSources。
    String shortAnswer = "结论来自 [深入了解 Codex 沙箱](dontskb-material:" + handle + ")。";
    var input = tasks.loadRunInput(lease);
    assertThat(delivery.assessProgress(input, shortAnswer).discardCandidate()).isFalse();
    var report =
        delivery.assess(
            input,
            new com.donts.backend.agent.application.execution.dto.EngineRunResult.Completed(
                shortAnswer, List.of()));
    assertThat(report.answer()).contains("dontskb-material:" + saved.metadata().id());
    tasks.finish(lease, report, null);

    var finished =
        conversations.snapshot(owner, conversation).tasks().stream()
            .filter(t -> t.id().equals(firstTask.id()))
            .findFirst()
            .orElseThrow();
    assertThat(finished.usedSources())
        .singleElement()
        .satisfies(used -> assertThat(used.material().id()).isEqualTo(saved.metadata().id()));

    // 4. 下一轮对话冻结工作集时，m1 保持永久稳定不重排。
    var secondCommand =
        PostMessageCommand.builder()
            .conversationId(conversation)
            .operationId(id())
            .content("继续总结")
            .build();
    messages.postMessage(secondCommand);
    var nextLease = tasks.claim().orElseThrow();
    try {
      var nextInput = tasks.loadRunInput(nextLease);
      assertThat(nextInput.visibleRefs())
          .anySatisfy(
              visible -> {
                assertThat(visible.handle()).isEqualTo("m1");
                assertThat(visible.ref()).isInstanceOf(MaterialRef.class);
                assertThat(((MaterialRef) visible.ref()).materialId())
                    .isEqualTo(saved.metadata().id());
              });
    } finally {
      tasks.finish(nextLease, null, "acceptance_finished");
    }
  }

  private static OutputRef outputRef(String taskId, WorkspaceOutputView output) {
    return new OutputRef(
        taskId, output.id(), output.version(), output.sha256(), output.relativePath());
  }

  private KnowledgeApi.DocumentSnapshot createArticle(String title, String body) {
    return knowledge.createDocument(owner, id(), title, content(body), null, null);
  }

  private DocumentContent content(String body) {
    return knowledge.parseMarkdown(body, List.of()).content();
  }

  private WorkspaceOutputView storeOutput(String task, long revision) {
    return storeOutput(
        task, revision, "历史工作成品.txt", "text/plain", "成品正文".getBytes(StandardCharsets.UTF_8));
  }

  private WorkspaceOutputView storeOutput(
      String task, long revision, String fileName, String mediaType, byte[] bytes) {
    String asset = id();
    String digest = ContentDigests.sha256(bytes);
    jdbc.update(
        "INSERT INTO assets(id,owner_id,object_key,file_name,content_type,size_bytes,sha256,state,created_at) "
            + "VALUES(?,?,?,?,?,?,?,'stored',now())",
        asset,
        owner,
        "agent/reference/" + asset,
        fileName,
        mediaType,
        (long) bytes.length,
        digest);
    Instant now = Instant.now();
    var output =
        WorkspaceOutputView.builder()
            .id(id())
            .relativePath("outputs/" + fileName)
            .workspacePath("outputs/" + fileName)
            .fileName(fileName)
            .role("output")
            .contentType(mediaType)
            .size(bytes.length)
            .sha256(digest)
            .assetId(asset)
            .sourceKind("explicit")
            .version(2)
            .createdAt(now)
            .updatedAt(now)
            .build();
    outputs.upsert(owner, conversation, task, revision, id(), output);
    var metadata =
        AssetApi.AssetView.builder()
            .id(asset)
            .fileName(fileName)
            .contentType(mediaType)
            .size(bytes.length)
            .sha256(digest)
            .createdAt(now)
            .build();
    when(assets.listOwned(
            org.mockito.ArgumentMatchers.eq(owner),
            org.mockito.ArgumentMatchers.argThat(
                ids -> ids != null && ids.size() == 1 && ids.contains(asset))))
        .thenReturn(List.of(metadata));
    when(assets.read(owner, asset)).thenReturn(new AssetApi.AssetDownload(metadata, bytes));
    return output;
  }

  private static String id() {
    return UUID.randomUUID().toString();
  }
}
