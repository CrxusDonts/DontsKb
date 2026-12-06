package com.donts.backend.identity.infrastructure.persistence.preferences;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface PreferencesMapper {
  @Select(
      """
      SELECT preferences::text
      FROM identity_accounts
      WHERE id = #{ownerId}
      """)
  String findOwned(@Param("ownerId") String ownerId);

  @Select(
      value =
          """
          UPDATE identity_accounts
          SET preferences = jsonb_build_object(
                'theme', 'system',
                'documentFont', 'sans',
                'documentWidth', 'standard'
              )
              || identity_accounts.preferences
              || jsonb_strip_nulls(CAST(#{patchJson} AS jsonb))
          WHERE id = #{ownerId}
          RETURNING preferences::text
          """,
      affectData = true)
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  String patchOwned(@Param("ownerId") String ownerId, @Param("patchJson") String patchJson);
}
