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
      "SELECT owner_id, value::text AS value_json, revision, updated_at FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='approval'")
  SettingsRow find(String owner);

  @Insert(
      "INSERT INTO agent_account_settings(owner_id, setting_type, value, revision) VALUES(#{owner}, 'approval', CAST(#{valueJson} AS jsonb), 0) ON CONFLICT (owner_id, setting_type) DO NOTHING")
  void initialize(String owner, String valueJson);

  @Select(
      "SELECT revision FROM agent_account_settings WHERE owner_id=#{owner} AND setting_type='approval' FOR UPDATE")
  long lock(String owner);

  @Update(
      "UPDATE agent_account_settings SET value=CAST(#{valueJson} AS jsonb), revision=revision+1, updated_at=clock_timestamp() WHERE owner_id=#{owner} AND setting_type='approval' AND revision=#{revision}")
  int save(String owner, long revision, String valueJson);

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
   * @param valueJson 审批设置 JSONB 载荷
   * @param revision 乐观锁版本号
   * @param updatedAt 最近更新时间
   */
  record SettingsRow(String ownerId, String valueJson, long revision, Instant updatedAt) {}

  /**
   * 幂等操作记录投影。
   *
   * @param requestFingerprint 请求摘要
   * @param receipt 已保存回执 JSON
   */
  record OperationRow(String requestFingerprint, String receipt) {}
}
