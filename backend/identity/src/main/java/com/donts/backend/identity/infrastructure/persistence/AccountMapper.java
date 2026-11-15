package com.donts.backend.identity.infrastructure.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface AccountMapper extends BaseMapper<AccountRow> {
  @Select("SELECT id, username, password_hash FROM identity_accounts WHERE username = #{username}")
  AccountRow findByUsername(String username);
}
