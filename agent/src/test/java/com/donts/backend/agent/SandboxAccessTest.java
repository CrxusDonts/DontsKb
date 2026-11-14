package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import java.util.*;
import org.junit.jupiter.api.Test;

class SandboxAccessTest {
  @Test
  void disabledTaskNeedsNoExternalConfigurationOrAssetReads() {
    var assets = mock(AssetApi.class);
    var versions = mock(CodeArtifactStore.class);
    var availability = mock(SandboxAvailability.class);
    new SandboxAdmissions(SandboxFixtures.provider(AssetApi.class, assets), versions, availability)
        .validate("owner", ExecutionInputs.empty());
    verifyNoInteractions(assets, versions, availability);
  }

  @Test
  void otherOwnerMaterialsAreRejectedIndependentlyOfExecutionAvailability() {
    var assets = mock(AssetApi.class);
    var versions = mock(CodeArtifactStore.class);
    var availability = mock(SandboxAvailability.class);
    var admissions =
        new SandboxAdmissions(
            SandboxFixtures.provider(AssetApi.class, assets), versions, availability);
    var input = new ExecutionInputs(List.of(UUID.randomUUID().toString()), null);
    when(assets.listOwned("owner", input.inputAssetIds())).thenReturn(List.of());
    assertThatThrownBy(() -> admissions.validate("owner", input))
        .isInstanceOf(BusinessException.class);
    var reuse =
        new ExecutionInputs(List.of(), new CodeArtifactRef(UUID.randomUUID().toString(), 1));
    when(versions.version("owner", reuse.reuse())).thenReturn(Optional.empty());
    assertThatThrownBy(() -> admissions.validate("owner", reuse))
        .isInstanceOf(BusinessException.class);
  }
}
