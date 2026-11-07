package com.donts.backend.knowledge.infrastructure.importexport.persistence;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface ImportMapper {
  @Select("SELECT id FROM identity_accounts WHERE id=#{owner} FOR NO KEY UPDATE")
  String lockOwner(String owner);

  @Select(
      "SELECT payload::text FROM exchange_import_operations WHERE owner_id=#{owner} AND"
          + " operation_id=#{id}")
  String find(@Param("owner") String owner, @Param("id") String id);

  @Insert(
      "INSERT INTO exchange_import_operations(owner_id,operation_id,payload)"
          + " VALUES(#{owner},#{id},CAST(#{payload} AS jsonb))")
  int insert(
      @Param("owner") String owner, @Param("id") String id, @Param("payload") String payload);

  @Update(
      "UPDATE exchange_import_operations SET payload=CAST(#{payload} AS jsonb) WHERE"
          + " owner_id=#{owner} AND operation_id=#{id}")
  int update(
      @Param("owner") String owner, @Param("id") String id, @Param("payload") String payload);
}
