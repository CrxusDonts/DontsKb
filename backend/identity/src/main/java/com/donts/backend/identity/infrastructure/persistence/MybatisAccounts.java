package com.donts.backend.identity.infrastructure.persistence;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.domain.model.Account;
import com.donts.backend.identity.domain.repository.AccountRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisAccounts implements AccountRepository {
  /**
   * 账号表的 MyBatis-Plus 数据访问入口。
   */
  private final AccountMapper mapper;

  @Override
  public Optional<Account> findByUsername(String username) {
    AccountRow row = mapper.findByUsername(username);
    return Optional.ofNullable(row).map(this::toAccount);
  }

  @Override
  public Optional<Account> findById(String id) {
    AccountRow row = mapper.selectById(id);
    return Optional.ofNullable(row).map(this::toAccount);
  }

  @Override
  public void insert(Account account) {
    AccountRow row = new AccountRow();
    row.setId(account.id());
    row.setUsername(account.username());
    row.setPasswordHash(account.passwordHash());
    try {
      mapper.insert(row);
    } catch (DuplicateKeyException _) {
      throw new BusinessException(ErrorCode.ACCOUNT_EXISTS);
    }
  }

  private Account toAccount(AccountRow row) {
    return new Account(row.getId(), row.getUsername(), row.getPasswordHash());
  }
}
