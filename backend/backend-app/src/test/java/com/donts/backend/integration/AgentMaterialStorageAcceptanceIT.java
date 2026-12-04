package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=true"})
class AgentMaterialStorageAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired TaskMaterialStore taskMaterials;
  @Autowired com.donts.backend.agent.application.model.ModelProfiles modelProfiles;
  @Autowired KnowledgeMaterials materials;
  @Autowired KnowledgeApi knowledge;
  @Autowired IdentityApi identity;
  @Autowired AssetUploadApi uploads;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptanceIT.environment(registry);
    String endpoint = AgentPersistenceAcceptanceIT.required("TEST_ASSET_ENDPOINT");
    if (!endpoint.matches("http://127[.]0[.]0[.]1:[0-9]+"))
      throw new IllegalStateException("Isolated TEST_ASSET_ENDPOINT required");
    registry.add("backend.asset.endpoint", () -> endpoint);
    registry.add("backend.asset.bucket", () -> "agent-test");
    registry.add("backend.asset.region", () -> "us-east-1");
    registry.add(
        "backend.asset.access-key",
        () -> AgentPersistenceAcceptanceIT.required("TEST_ASSET_ACCESS_KEY"));
    registry.add(
        "backend.asset.secret-key",
        () -> AgentPersistenceAcceptanceIT.required("TEST_ASSET_SECRET_KEY"));
  }

  @Test
  void wholeWebBodyBeyond64KiBSurvivesStorageAndUnicodePagination() {
    String owner =
        identity
            .initialize(
                "web-" + UUID.randomUUID().toString().substring(0, 10),
                "isolated-material-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    tasks.enqueue(
        EnqueueTaskCommand.builder()
            .session(session)
            .conversationId(conversation)
            .operationId(UUID.randomUUID().toString())
            .goal("网页全文持久化")
            .build());
    var lease = tasks.claim().orElseThrow();
    String body = "网页开头\n" + "中文😀与引号\"\n".repeat(8000) + "\n网页最后一段-END";
    var saved =
        materials.webpage(
            lease,
            UUID.randomUUID().toString(),
            "tavily:extract:" + UUID.randomUUID(),
            "完整网页",
            body);
    assertThat(saved.metadata().byteSize()).isGreaterThan(65536);
    assertThat(saved.body()).isNull();
    assertThat(saved.assetId()).isNotBlank();
    var reloaded = taskMaterials.readMaterial(owner, lease.taskId(), saved.metadata().id());
    assertThat(materials.content(owner, reloaded)).isEqualTo(body);
    StringBuilder joined = new StringBuilder();
    int offset = 0;
    while (true) {
      var page = materials.page(owner, reloaded, offset);
      joined.append(page.text());
      if (page.nextOffset() == null) break;
      offset = page.nextOffset();
    }
    assertThat(joined.toString()).isEqualTo(body);
    assertThatThrownBy(
            () ->
                jdbc.update(
                    "UPDATE agent_task_materials SET external_source=? WHERE id=?",
                    "mcp:ordinary",
                    saved.metadata().id()))
        .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    assertThatThrownBy(
            () ->
                materials.external(
                    lease, UUID.randomUUID().toString(), "mcp:ordinary", "普通材料", body))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(
            () ->
                taskMaterials.readMaterial(
                    UUID.randomUUID().toString(), lease.taskId(), saved.metadata().id()))
        .isInstanceOf(BusinessException.class);
    tasks.finish(lease, null, "acceptance_finished");
  }

  @Test
  void staleWorkerUploadRemainsRecoverableByOriginalMaterialKeyWithoutDuplicateObject() {
    var owner =
        identity
            .initialize(
                "blob-" + UUID.randomUUID().toString().substring(0, 10),
                "isolated-material-password-2026")
            .id();
    PersonalModelFixture.select(modelProviders, modelProfiles, owner);
    var session = AgentPersistenceAcceptanceIT.activeSession(owner);
    String text = "冻结正文".repeat(4000);
    var doc =
        knowledge.createDocument(
            owner,
            UUID.randomUUID().toString(),
            "幂等材料",
            knowledge.parseMarkdown(text, List.of()).content(),
            null,
            null);
    var frozen = materials.freeze(owner, doc.id());
    var conversation =
        conversations.createConversation(session, UUID.randomUUID().toString(), null, null).id();
    var task =
        tasks.enqueue(
            EnqueueTaskCommand.builder()
                .session(session)
                .conversationId(conversation)
                .operationId(UUID.randomUUID().toString())
                .goal("恢复材料")
                .contextMaterials(List.of(frozen))
                .build());
    var lease = tasks.claim().orElseThrow();
    var uploaded =
        uploads.uploadOnce(
            owner,
            frozen.metadata().id(),
            "agent-material-" + frozen.metadata().id() + ".md",
            "text/markdown",
            frozen.body().getBytes(StandardCharsets.UTF_8));
    jdbc.update(
        "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE id=?", lease.runId());
    String documentId = doc.id();
    String uploadedAssetId = uploaded.id();
    assertThatThrownBy(() -> taskMaterials.materialBlob(lease, documentId, uploadedAssetId))
        .isInstanceOf(BusinessException.class);
    tasks.recoverExpired();
    tasks.resume(session, task.id(), UUID.randomUUID().toString(), 1);
    var next = tasks.claim().orElseThrow();
    var recovered = materials.freeze(next, doc.id());
    assertThat(recovered.assetId()).isEqualTo(uploaded.id());
    assertThat(recovered.body()).isNull();
    assertThat(materials.page(owner, recovered, 0).text()).startsWith("冻结正文");
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM assets WHERE owner_id=?", Integer.class, owner))
        .isEqualTo(1);
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM asset_upload_requests WHERE owner_id=?",
                Integer.class,
                owner))
        .isEqualTo(1);
    tasks.finish(next, null, "acceptance_finished");
  }
}
