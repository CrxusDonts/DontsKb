package com.donts.backend.agent.application.model.port;

import com.donts.backend.agent.application.model.dto.*;
import java.util.List;
import java.util.Optional;

public interface ModelProfileStore {
  long lock(String owner);

  int activeCount(String owner);

  ModelCatalogHead head(String owner);

  List<ModelProfileView> list(String owner, String after, int limit);

  Optional<ModelCatalogCursor> cursor(String owner, String cursor);

  void insertCursor(String owner, String cursor, long revision, String after);

  long nextConfigurationRevision(String owner);

  Optional<ModelProfileView> find(String owner, String profileId);

  Optional<ModelConfiguration> configuration(String owner, String versionId);

  Optional<ModelProfileReceipt> operation(String owner, String operation);

  void save(
      String owner,
      long catalogRevision,
      ModelProfileView profile,
      ModelConfiguration configuration);

  void record(String owner, String operation, ModelProfileReceipt receipt);

  void selectDefault(String owner, ModelSelection selection, long catalogRevision);

  void archive(
      String owner, ModelProfileView profile, long catalogRevision, ModelSelection replacement);
}
