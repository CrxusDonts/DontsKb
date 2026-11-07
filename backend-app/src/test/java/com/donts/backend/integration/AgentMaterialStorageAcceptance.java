package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.identity.api.IdentityApi;
import com.donts.backend.knowledge.api.KnowledgeApi;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = {"backend.agent.worker-enabled=false", "backend.asset.enabled=true"})
class AgentMaterialStorageAcceptance {
  @Autowired TaskStore tasks;
  @Autowired KnowledgeMaterials materials;
  @Autowired KnowledgeApi knowledge;
  @Autowired IdentityApi identity;
  @Autowired AssetUploadApi uploads;
  @Autowired JdbcTemplate jdbc;

  @DynamicPropertySource
  static void environment(DynamicPropertyRegistry registry) {
    AgentPersistenceAcceptance.environment(registry);
    String endpoint = AgentPersistenceAcceptance.required("TEST_ASSET_ENDPOINT");
    if (!endpoint.matches("http://127[.]0[.]0[.]1:[0-9]+"))
      throw new IllegalStateException("Isolated TEST_ASSET_ENDPOINT required");
    registry.add("backend.asset.endpoint", () -> endpoint);
    registry.add("backend.asset.bucket", () -> "agent-test");
    registry.add("backend.asset.region", () -> "us-east-1");
    registry.add(
        "backend.asset.access-key",
        () -> AgentPersistenceAcceptance.required("TEST_ASSET_ACCESS_KEY"));
    registry.add(
        "backend.asset.secret-key",
        () -> AgentPersistenceAcceptance.required("TEST_ASSET_SECRET_KEY"));
  }

  @Test
  void staleWorkerUploadRemainsRecoverableByOriginalMaterialKeyWithoutDuplicateObject() {
    var owner =
        identity
            .initialize(
                "blob-" + UUID.randomUUID().toString().substring(0, 10),
                "isolated-material-password-2026")
            .id();
    var session = new SessionReference(owner, "b".repeat(64));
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
    var conversation = tasks.createConversation(owner, UUID.randomUUID().toString()).id();
    var task =
        tasks.enqueue(
            session,
            conversation,
            UUID.randomUUID().toString(),
            "恢复材料",
            AgentPersistenceAcceptance.MODEL,
            "research",
            List.of(frozen));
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
    assertThatThrownBy(() -> tasks.materialBlob(lease, doc.id(), uploaded.id()))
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
