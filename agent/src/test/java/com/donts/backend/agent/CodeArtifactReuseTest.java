package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.AssetApi.*;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;

class CodeArtifactReuseTest {
  @Test
  void loadingInAnotherConversationUsesOriginalSourceBytesAndFixedTemplate() throws Exception {
    var code = mock(CodeArtifacts.class);
    var assets = mock(AssetApi.class);
    var store = mock(SandboxStore.class);
    var tasks = mock(TaskStore.class);
    when(tasks.fenced(any(), any())).thenAnswer(c -> ((Supplier<?>) c.getArgument(1)).get());
    when(store.template("owner", "new-task")).thenReturn("fixed");
    byte[] source = "print('原版本')".getBytes(java.nio.charset.StandardCharsets.UTF_8),
        environment = "python3".getBytes();
    var a =
        AssetView.builder()
            .id(UUID.randomUUID().toString())
            .fileName("main.py")
            .size(source.length)
            .sha256(CodeArtifacts.hash(source))
            .createdAt(Instant.now())
            .build();
    var b =
        AssetView.builder()
            .id(UUID.randomUUID().toString())
            .fileName("requirements.txt")
            .size(environment.length)
            .sha256(CodeArtifacts.hash(environment))
            .createdAt(Instant.now())
            .build();
    var files =
        List.of(
            new CodeArtifactFile(CodeFileRole.SOURCE, "main.py", "main.py", null, a),
            new CodeArtifactFile(
                CodeFileRole.ENVIRONMENT, "requirements.txt", "requirements.txt", null, b));
    var manifest =
        CodeArtifactManifest.builder()
            .title("original")
            .entrypoint("main.py")
            .runtime("python")
            .templateId("fixed")
            .files(files)
            .build();
    var ref = new CodeArtifactRef(UUID.randomUUID().toString(), 1);
    var version =
        CodeArtifactVersion.builder()
            .id("old-draft")
            .ownerId("owner")
            .taskId("old-task")
            .conversationId("old-conversation")
            .artifactId(ref.artifactId())
            .version(1)
            .manifest(manifest)
            .files(files)
            .state("published")
            .build();
    when(code.get("owner", ref)).thenReturn(version);
    when(assets.read("owner", a.id())).thenReturn(new AssetDownload(a, source));
    when(assets.read("owner", b.id())).thenReturn(new AssetDownload(b, environment));
    var workspace =
        new WorkspaceFiles(
            store,
            code,
            SandboxFixtures.provider(AssetApi.class, assets),
            SandboxFixtures.provider(AssetUploadApi.class, mock(AssetUploadApi.class)),
            tasks,
            mock(MaterialContentReader.class));
    var sandbox = mock(FencedSandbox.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("new-task")
            .conversationId("new-conversation")
            .build();
    assertThat(workspace.load(lease, sandbox, ref)).isEqualTo(version);
    verify(sandbox).uploadFile("main.py", source);
    verify(sandbox).uploadFile("requirements.txt", environment);
    verify(tasks, never()).snapshot("owner", "old-conversation");
    when(store.template("owner", "new-task")).thenReturn("different");
    assertThatThrownBy(() -> workspace.load(lease, sandbox, ref))
        .isInstanceOf(RuntimeException.class);
  }
}
