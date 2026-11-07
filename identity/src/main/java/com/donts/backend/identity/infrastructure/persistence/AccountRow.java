package com.donts.backend.identity.infrastructure.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
@TableName("identity_accounts")
public class AccountRow {
  /**
   * 服务端生成的账号主键。
   */
  @TableId private String id;

  /**
   * 归一化后的唯一用户名。
   */
  private String username;

  /**
   * BCrypt 密码摘要，仅用于验证，不参与日志输出。
   */
  private String passwordHash;
}
