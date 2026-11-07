package com.donts.backend.identity.domain.repository;

import com.donts.backend.identity.domain.model.Account;
import java.util.Optional;

public interface AccountRepository {
  Optional<Account> findByUsername(String username);

  Optional<Account> findById(String id);

  void insert(Account account);
}
