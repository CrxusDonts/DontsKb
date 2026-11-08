package com.donts.backend.asset.infrastructure.persistence;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface AssetUploadMapper {
  @Insert(
      "INSERT INTO asset_upload_requests(owner_id,operation_id,asset_id,prepared) VALUES(#{owner},#{operation},#{asset},CAST(#{prepared} AS jsonb)) ON CONFLICT(owner_id,operation_id) DO NOTHING")
  void reserve(String owner, String operation, String asset, String prepared);

  @Select(
      "SELECT prepared::text FROM asset_upload_requests WHERE owner_id=#{owner} AND operation_id=#{operation}")
  String find(String owner, String operation);
}
