package com.donts.backend.agent.infrastructure.persistence.approval;

import java.time.Instant;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 账号默认审批模式及幂等操作表的 MyBatis Mapper。 */
@Mapper
public interface ApprovalSettingsMapper {
  @Select(
      "SELECT owner_id, default_mode, revision, updated_at FROM agent_approval_settings WHERE owner_id=#{owner}")
  SettingsRow find(String owner);

  @Insert(
      "INSERT INTO agent_approval_settings(owner_id, default_mode, revision) VALUES(#{owner}, 'default', 0) ON CONFLICT (owner_id) DO NOTHING")
  void initialize(String owner);

  @Select("SELECT revision FROM agent_approval_settings WHERE owner_id=#{owner} FOR UPDATE")
  long lock(String owner);

  @Update(
      "UPDATE agent_approval_settings SET default_mode=#{mode}, revision=revision+1, updated_at=clock_timestamp() WHERE owner_id=#{owner} AND revision=#{revision}")
  int save(String owner, long revision, String mode);

  @Select(
      "SELECT fingerprint AS request_fingerprint, receipt::text AS receipt FROM agent_idempotency_operations WHERE owner_id=#{owner} AND scope='approval_settings' AND scope_key='' AND operation_id=#{operation}")
  OperationRow operation(String owner, String operation);

  @Insert(
      "INSERT INTO agent_idempotency_operations(owner_id, scope, scope_key, operation_id, fingerprint, receipt) VALUES(#{owner}, 'approval_settings', '', #{operation}, #{fingerprint}, CAST(#{receipt} AS jsonb))")
  void record(String owner, String operation, String fingerprint, String receipt);

  /**
   * 设置行投影。
   *
   * @param ownerId 账号标识
   * @param defaultMode 默认审批模式编码
   * @param revision 乐观锁版本号
   * @param updatedAt 最近更新时间
   */
  record SettingsRow(String ownerId, String defaultMode, long revision, Instant updatedAt) {}

  /**
   * 幂等操作记录投影。
   *
   * @param requestFingerprint 请求摘要
   * @param receipt 已保存回执 JSON
   */
  record OperationRow(String requestFingerprint, String receipt) {}
}
