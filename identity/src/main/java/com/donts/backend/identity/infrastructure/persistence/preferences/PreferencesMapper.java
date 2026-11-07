package com.donts.backend.identity.infrastructure.persistence.preferences;

import org.apache.ibatis.annotations.Arg;
import org.apache.ibatis.annotations.ConstructorArgs;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface PreferencesMapper {
  @Select(
      """
      SELECT theme, document_font, document_width
      FROM settings_preferences WHERE owner_id = #{ownerId}
      """)
  @ConstructorArgs({
    @Arg(column = "theme", javaType = String.class),
    @Arg(column = "document_font", javaType = String.class),
    @Arg(column = "document_width", javaType = String.class)
  })
  PreferencesRow findOwned(@Param("ownerId") String ownerId);

  @Select(
      value =
          """
          INSERT INTO settings_preferences (owner_id, theme, document_font, document_width)
          VALUES (#{ownerId}, COALESCE(#{theme,jdbcType=VARCHAR}, 'system'),
                  COALESCE(#{documentFont,jdbcType=VARCHAR}, 'sans'),
                  COALESCE(#{documentWidth,jdbcType=VARCHAR}, 'standard'))
          ON CONFLICT (owner_id) DO UPDATE
          SET theme = COALESCE(#{theme,jdbcType=VARCHAR}, settings_preferences.theme),
              document_font = COALESCE(#{documentFont,jdbcType=VARCHAR}, settings_preferences.document_font),
              document_width = COALESCE(#{documentWidth,jdbcType=VARCHAR}, settings_preferences.document_width)
          RETURNING theme, document_font, document_width
          """,
      affectData = true)
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  @ConstructorArgs({
    @Arg(column = "theme", javaType = String.class),
    @Arg(column = "document_font", javaType = String.class),
    @Arg(column = "document_width", javaType = String.class)
  })
  PreferencesRow patchOwned(
      @Param("ownerId") String ownerId,
      @Param("theme") String theme,
      @Param("documentFont") String documentFont,
      @Param("documentWidth") String documentWidth);
}
