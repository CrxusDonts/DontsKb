package com.donts.backend.agent.infrastructure.persistence.model;

import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.infrastructure.persistence.settings.AgentAccountSettingValues.ModelCatalogValue;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisModelProfileStore implements ModelProfileStore {
  /** 模型目录分页游标业务有效期（30 分钟）。 */
  private static final Duration CURSOR_TTL = Duration.ofMinutes(30);

  /** mapper 的可信配置或持久化入口。 */
  private final ModelProfileMapper mapper;

  public long lock(String owner) {
    mapper.initializeCatalog(owner);
    return mapper.lockCatalog(owner);
  }

  public Optional<ModelProviderRecord> provider(String owner, String id) {
    return Optional.ofNullable(mapper.provider(owner, id));
  }

  public List<ModelProviderRecord> providers(String owner) {
    return mapper.providerIds(owner).stream().map(id -> provider(owner, id).orElseThrow()).toList();
  }

  public List<ModelProfileView> providerProfiles(String owner, String provider) {
    return mapper.providerProfileIds(owner, provider).stream()
        .map(id -> find(owner, id).orElseThrow())
        .toList();
  }

  public void insertProvider(ModelProviderRecord provider) {
    mapper.insertProvider(provider);
    mapper.insertProviderVersion(provider);
  }

  public void updateProvider(ModelProviderRecord provider) {
    if (!provider.archived()) {
      mapper.insertProviderVersion(provider);
    }
    if (mapper.updateProvider(provider) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public void updateProviderHead(ModelProviderRecord provider) {
    if (mapper.updateProvider(provider) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public void advance(String owner, long revision) {
    if (mapper.advance(owner, revision) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public Optional<String> providerOperationHash(String owner, String operation) {
    return Optional.ofNullable(mapper.providerOperationHash(owner, operation));
  }

  public Optional<ModelProviderView> providerOperationReceipt(String owner, String operation) {
    return Optional.ofNullable(mapper.providerOperationReceipt(owner, operation))
        .map(json -> JsonUtils.fromJson(json, ModelProviderView.class));
  }

  public void recordProviderOperation(
      String owner, String operation, String hash, ModelProviderView receipt) {
    mapper.recordProviderOperation(owner, operation, hash, JsonUtils.toJson(receipt));
  }

  public int activeCount(String owner) {
    return mapper.activeCount(owner);
  }

  public ModelCatalogHead head(String owner) {
    String json = mapper.headJson(owner);
    if (json == null) {
      return new ModelCatalogHead(null, null);
    }
    ModelCatalogValue value = JsonUtils.fromJson(json, ModelCatalogValue.class);
    return new ModelCatalogHead(value.defaultSource(), value.defaultProfileId());
  }

  public List<ModelProfileView> list(String owner, String after, int limit) {
    return mapper.listIds(owner, after, limit).stream()
        .map(id -> find(owner, id).orElseThrow())
        .toList();
  }

  public Optional<ModelCatalogCursor> cursor(String owner, String cursor) {
    String json = mapper.cursorJson(owner, cursor);
    if (json == null) {
      return Optional.empty();
    }
    ModelCatalogCursorReceipt receipt = JsonUtils.fromJson(json, ModelCatalogCursorReceipt.class);
    if (receipt.expiresAt() == null || !receipt.expiresAt().isAfter(Instant.now())) {
      return Optional.empty();
    }
    return Optional.of(new ModelCatalogCursor(receipt.catalogRevision(), receipt.afterProfileId()));
  }

  public void insertCursor(String owner, String cursor, long revision, String after) {
    ModelCatalogCursorReceipt receipt =
        new ModelCatalogCursorReceipt(revision, after, Instant.now().plus(CURSOR_TTL));
    mapper.insertCursor(owner, cursor, JsonUtils.toJson(receipt));
  }

  public long nextConfigurationRevision(String owner) {
    return mapper.nextConfigurationRevision(owner);
  }

  public Optional<ModelProfileView> find(String owner, String id) {
    return Optional.ofNullable(mapper.find(owner, id))
        .map(json -> JsonUtils.fromJson(json, ModelProfileView.class));
  }

  @Override
  public Optional<String> apiStyle(String owner, String profileId) {
    return Optional.ofNullable(mapper.findApiStyle(owner, profileId));
  }

  public Optional<ModelConfiguration> configuration(String owner, String version) {
    return Optional.ofNullable(mapper.configuration(owner, version));
  }

  public Optional<ModelProfileReceipt> operation(String owner, String operation) {
    String receipt = mapper.operation(owner, operation);
    if (receipt == null) {
      return Optional.empty();
    }
    try {
      return Optional.of(JsonUtils.fromJson(receipt, ModelProfileReceipt.class));
    } catch (RuntimeException unavailable) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
  }

  @Transactional
  public void save(
      String owner,
      long catalogRevision,
      ModelProfileView profile,
      ModelConfiguration configuration) {
    if (profile.revision() == 1) {
      mapper.profile(owner, profile);
    } else {
      if (mapper.updateProfile(owner, profile) != 1) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
    }
    mapper.profileVersion(
        owner,
        profile,
        configuration,
        JsonUtils.toJson(profile.options()),
        JsonUtils.toJson(profile.supportedEfforts()));
    if (mapper.advance(owner, catalogRevision) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public void record(String owner, String operation, ModelProfileReceipt receipt) {
    mapper.record(owner, operation, JsonUtils.toJson(receipt));
  }

  public void selectDefault(String owner, ModelSelection selection, long revision) {
    String valueJson =
        JsonUtils.toJson(new ModelCatalogValue(selection.source(), selection.profileId()));
    if (mapper.selectDefault(owner, valueJson, revision) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public void archive(
      String owner, ModelProfileView profile, long revision, ModelSelection replacement) {
    if (mapper.archive(owner, profile) != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    int changed;
    if (replacement == null) {
      changed = mapper.advance(owner, revision);
    } else {
      String valueJson =
          JsonUtils.toJson(new ModelCatalogValue(replacement.source(), replacement.profileId()));
      changed = mapper.selectDefault(owner, valueJson, revision);
    }
    if (changed != 1) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }
}
