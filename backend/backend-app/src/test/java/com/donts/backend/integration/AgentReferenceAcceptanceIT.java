package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.ConversationMessageService;
import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.PostMessageCommand;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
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
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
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
  @Autowired KnowledgeApi knowledge;
  @Autowired CaptureAgentApi captures;
  @Autowired CaptureCommandService captureCommands;
  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired KnowledgeMaterials materials;
  @Autowired TaskStore tasks;
  @Autowired TaskMaterialStore taskMaterials;
  @Autowired WorkspaceOutputStore outputs;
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
    conversation = conversations.createConversation(owner, id()).id();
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
    var task = messages.postMessage(request).task();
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
      String otherConversation = conversations.createConversation(owner, id()).id();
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

  private KnowledgeApi.DocumentSnapshot createArticle(String title, String body) {
    return knowledge.createDocument(owner, id(), title, content(body), null, null);
  }

  private DocumentContent content(String body) {
    return knowledge.parseMarkdown(body, List.of()).content();
  }

  private WorkspaceOutputView storeOutput(String task, long revision) {
    String asset = id();
    String digest = "a".repeat(64);
    jdbc.update(
        "INSERT INTO assets(id,owner_id,object_key,file_name,content_type,size_bytes,sha256,state,created_at) "
            + "VALUES(?,?,?,?,?,?,?,'stored',now())",
        asset,
        owner,
        "agent/reference/" + asset,
        "历史工作成品.txt",
        "text/plain",
        5L,
        digest);
    Instant now = Instant.now();
    var output =
        WorkspaceOutputView.builder()
            .id(id())
            .relativePath("outputs/result.txt")
            .workspacePath("outputs/result.txt")
            .fileName("历史工作成品.txt")
            .role("output")
            .contentType("text/plain")
            .size(5L)
            .sha256(digest)
            .assetId(asset)
            .sourceKind("explicit")
            .version(2)
            .createdAt(now)
            .updatedAt(now)
            .build();
    outputs.upsert(owner, conversation, task, revision, id(), output);
    return output;
  }

  private static String id() {
    return UUID.randomUUID().toString();
  }
}
