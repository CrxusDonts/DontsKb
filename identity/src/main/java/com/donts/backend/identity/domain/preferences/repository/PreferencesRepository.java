package com.donts.backend.identity.domain.preferences.repository;

import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.PreferencesPatch;
import java.util.Optional;

public interface PreferencesRepository {
  Optional<Preferences> findOwned(String ownerId);

  Preferences patchOwned(String ownerId, PreferencesPatch patch);
}
