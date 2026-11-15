package com.donts.backend.blog.infrastructure.persistence;

import com.donts.backend.blog.domain.model.MediaBinding;
import com.donts.backend.blog.domain.model.PublicationSnapshot;
import com.donts.backend.blog.domain.repository.PublishingRepository.TagCount;
import java.time.Instant;
import java.util.List;
import lombok.Builder;
import org.apache.ibatis.annotations.*;

@Mapper
public interface PublishingMapper {
  /**
   * 私有管理列表始终限定owner；过滤在SQL中完成后再分页，不截断后内存筛选。
   */
  String MANAGEMENT_FILTER =
      """
      FROM publishing_posts p WHERE p.owner_id=#{owner}
      AND (#{q}='' OR position(lower(#{q}) IN lower(p.metadata->>'title')) > 0)
      AND (#{status}='' OR (#{status}='published' AND p.current_version_id IS NOT NULL)
        OR (#{status}='unpublished' AND p.current_version_id IS NULL AND p.fixed_slug IS NULL)
        OR (#{status}='withdrawn' AND p.current_version_id IS NULL AND p.fixed_slug IS NOT NULL))
      AND (#{tag}='' OR EXISTS(SELECT 1 FROM jsonb_array_elements(p.metadata->'tags') t WHERE t->>'slug'=#{tag}))
      """;

  /**
   * 匿名读取只能从站点与文章当前指针取得版本，旧版本和撤回均不可见。
   */
  String PUBLIC_FILTER =
      """
      FROM publishing_sites s JOIN publishing_posts p ON p.site_id=s.id
      JOIN publishing_versions v ON v.id=p.current_version_id AND v.owner_id=s.owner_id
      WHERE s.site_key=#{site} AND s.current_version_id IS NOT NULL
      AND (#{q}='' OR position(lower(#{q}) IN lower((v.snapshot->'metadata'->>'title') || E'\\n' || v.search_text)) > 0)
      AND (#{tag}='' OR EXISTS(SELECT 1 FROM jsonb_array_elements(v.snapshot->'metadata'->'tags') t WHERE t->>'slug'=#{tag}))
      """;

  @Select(
      """
      <script>
      SELECT EXISTS (
        SELECT 1 FROM publishing_sites s
        JOIN publishing_versions sv ON sv.id=s.current_version_id
          AND sv.site_id=s.id AND sv.owner_id=s.owner_id
        WHERE s.site_key=#{site}
        <if test="slug != null">
          AND EXISTS (
            SELECT 1 FROM publishing_posts p
            JOIN publishing_versions pv ON pv.id=p.current_version_id AND pv.owner_id=s.owner_id
            WHERE p.site_id=s.id AND p.fixed_slug=#{slug}
          )
        </if>
      )
      </script>
      """)
  boolean publicPageExists(@Param("site") String site, @Param("slug") String slug);

  @Select("SELECT id FROM identity_accounts WHERE id = #{owner} FOR NO KEY UPDATE")
  String lockOwner(String owner);

  @Select(
      "SELECT id, owner_id, revision, draft::text, current_version_id FROM publishing_sites WHERE"
          + " owner_id = #{owner}")
  SiteRow site(String owner);

  @Select(
      "SELECT id, owner_id, revision, draft::text, current_version_id FROM publishing_sites WHERE"
          + " site_key = #{key}")
  SiteRow siteByKey(String key);

  @Insert(
      """
      INSERT INTO publishing_sites(id, owner_id, site_key, revision, draft, current_version_id)
      VALUES(#{id}, #{owner}, #{key}, #{revision}, CAST(#{draft} AS jsonb), #{current,jdbcType=VARCHAR})
      ON CONFLICT(owner_id) DO UPDATE SET site_key=EXCLUDED.site_key, revision=EXCLUDED.revision,
        draft=EXCLUDED.draft, current_version_id=EXCLUDED.current_version_id
      """)
  int saveSite(
      @Param("id") String id,
      @Param("owner") String owner,
      @Param("key") String key,
      @Param("revision") long revision,
      @Param("draft") String draft,
      @Param("current") String current);

  @Select(
      "SELECT id, owner_id, site_id, source_document_id, revision, metadata::text,"
          + " current_version_id, fixed_slug, published_at FROM publishing_posts WHERE"
          + " owner_id=#{owner} AND id=#{id}")
  PostRow post(@Param("owner") String owner, @Param("id") String id);

  @Select(
      "SELECT id, owner_id, site_id, source_document_id, revision, metadata::text,"
          + " current_version_id, fixed_slug, published_at FROM publishing_posts WHERE"
          + " owner_id=#{owner} AND source_document_id=#{source}")
  PostRow postForSource(@Param("owner") String owner, @Param("source") String source);

  @Insert(
      """
      INSERT INTO publishing_posts(id,owner_id,site_id,source_document_id,revision,metadata,current_version_id,fixed_slug,published_at)
      VALUES(#{post.id},#{post.ownerId},#{post.siteId},#{post.sourceDocumentId},#{post.revision},CAST(#{post.metadata} AS jsonb),#{post.currentVersionId,jdbcType=VARCHAR},#{post.fixedSlug,jdbcType=VARCHAR},#{post.publishedAt,jdbcType=TIMESTAMP})
      ON CONFLICT(id) DO UPDATE SET revision=EXCLUDED.revision, metadata=EXCLUDED.metadata,
        current_version_id=EXCLUDED.current_version_id, fixed_slug=EXCLUDED.fixed_slug, published_at=EXCLUDED.published_at
      WHERE publishing_posts.owner_id=EXCLUDED.owner_id
      """)
  int savePost(@Param("post") PostRow post);

  @Select("SELECT count(*) " + MANAGEMENT_FILTER)
  long managementCount(
      @Param("owner") String owner,
      @Param("q") String q,
      @Param("status") String status,
      @Param("tag") String tag);

  @Select(
      "SELECT"
          + " p.id,p.owner_id,p.site_id,p.source_document_id,p.revision,p.metadata::text,p.current_version_id,p.fixed_slug,p.published_at"
          + " "
          + MANAGEMENT_FILTER
          + " ORDER BY p.id LIMIT #{limit} OFFSET #{offset}")
  List<PostRow> management(
      @Param("owner") String owner,
      @Param("q") String q,
      @Param("status") String status,
      @Param("tag") String tag,
      @Param("limit") int limit,
      @Param("offset") long offset);

  @Insert(
      "INSERT INTO publishing_previews(id,owner_id,site_id,post_id,snapshot,expires_at)"
          + " VALUES(#{id},#{owner},#{site},#{post,jdbcType=VARCHAR},CAST(#{snapshot} AS"
          + " jsonb),#{expires})")
  int preview(
      @Param("id") String id,
      @Param("owner") String owner,
      @Param("site") String site,
      @Param("post") String post,
      @Param("snapshot") String snapshot,
      @Param("expires") Instant expires);

  @Select(
      "SELECT snapshot::text FROM publishing_previews WHERE owner_id=#{owner} AND id=#{id} AND"
          + " consumed=false")
  String previewOwned(@Param("owner") String owner, @Param("id") String id);

  @Update(
      "UPDATE publishing_previews SET consumed=true WHERE owner_id=#{owner} AND id=#{id} AND"
          + " consumed=false")
  int consume(@Param("owner") String owner, @Param("id") String id);

  @Insert(
      """
      <script>INSERT INTO publishing_preview_assets(preview_id,owner_id,asset_id) VALUES
      <foreach collection="resources" item="r" separator=",">(#{id},#{owner},#{r.assetId})</foreach>
      </script>
      """)
  int previewAssets(
      @Param("id") String id,
      @Param("owner") String owner,
      @Param("resources") List<MediaBinding> resources);

  @Insert(
      "INSERT INTO"
          + " publishing_versions(id,owner_id,site_id,post_id,version,snapshot,search_text,published_at)"
          + " VALUES(#{snapshot.id},#{snapshot.ownerId},#{snapshot.siteId},#{snapshot.postId,jdbcType=VARCHAR},#{snapshot.version},CAST(#{json} AS"
          + " jsonb),#{snapshot.projection.text},#{published})")
  int version(
      @Param("snapshot") PublicationSnapshot snapshot,
      @Param("json") String json,
      @Param("published") Instant published);

  @Insert(
      """
      <script>INSERT INTO publishing_version_assets(version_id,owner_id,asset_id,public_key) VALUES
      <foreach collection="resources" item="r" separator=",">(#{id},#{owner},#{r.assetId},#{r.key,jdbcType=VARCHAR})</foreach>
      </script>
      """)
  int versionAssets(
      @Param("id") String id,
      @Param("owner") String owner,
      @Param("resources") List<MediaBinding> resources);

  @Select("SELECT snapshot::text FROM publishing_versions WHERE owner_id=#{owner} AND id=#{id}")
  String versionOwned(@Param("owner") String owner, @Param("id") String id);

  @Select(
      "SELECT COALESCE(max(version),0)+1 FROM publishing_versions WHERE owner_id=#{owner} AND"
          + " (post_id=#{subject} OR (post_id IS NULL AND site_id=#{subject}))")
  long nextVersion(@Param("owner") String owner, @Param("subject") String subject);

  @Select(
      "SELECT request_hash,receipt::text FROM publishing_operations WHERE owner_id=#{owner} AND"
          + " operation_id=#{operation}")
  OperationRow operation(@Param("owner") String owner, @Param("operation") String operation);

  @Insert(
      "INSERT INTO publishing_operations(owner_id,operation_id,request_hash,receipt)"
          + " VALUES(#{owner},#{operation},#{hash},CAST(#{receipt} AS jsonb))")
  int operationSave(
      @Param("owner") String owner,
      @Param("operation") String operation,
      @Param("hash") String hash,
      @Param("receipt") String receipt);

  @Select("SELECT count(*) " + PUBLIC_FILTER)
  long publicCount(@Param("site") String site, @Param("q") String q, @Param("tag") String tag);

  @Select(
      "<script>SELECT v.snapshot::text,v.published_at,p.published_at AS first_published_at "
          + PUBLIC_FILTER
          + " ORDER BY <if test='!chronological'>CAST(v.snapshot->'metadata'->>'pinned' AS boolean)"
          + " DESC,</if> p.published_at DESC,p.id DESC LIMIT #{limit} OFFSET #{offset}</script>")
  List<PublishedRow> publicPosts(
      @Param("site") String site,
      @Param("q") String q,
      @Param("tag") String tag,
      @Param("chronological") boolean chronological,
      @Param("limit") int limit,
      @Param("offset") long offset);

  @Select(
      "SELECT v.snapshot::text,v.published_at,p.published_at AS first_published_at FROM"
          + " publishing_sites s JOIN publishing_posts p ON p.site_id=s.id JOIN publishing_versions"
          + " v ON v.id=p.current_version_id AND v.owner_id=s.owner_id WHERE s.site_key=#{site} AND"
          + " s.current_version_id IS NOT NULL AND p.fixed_slug=#{slug}")
  PublishedRow publicPost(@Param("site") String site, @Param("slug") String slug);

  @Select(
      "SELECT v.snapshot::text,v.published_at,COALESCE(p.published_at,v.published_at) AS"
          + " first_published_at FROM publishing_sites s JOIN publishing_versions v ON"
          + " v.site_id=s.id AND v.owner_id=s.owner_id LEFT JOIN publishing_posts p ON"
          + " p.id=v.post_id AND p.owner_id=s.owner_id WHERE s.site_key=#{site} AND"
          + " s.current_version_id IS NOT NULL AND v.id=#{id} AND (s.current_version_id=v.id OR"
          + " p.current_version_id=v.id)")
  PublishedRow publicVersion(@Param("site") String site, @Param("id") String id);

  @Select(
      "SELECT count(DISTINCT t->>'slug') FROM publishing_sites s JOIN publishing_posts p ON"
          + " p.site_id=s.id JOIN publishing_versions v ON v.id=p.current_version_id CROSS JOIN"
          + " LATERAL jsonb_array_elements(v.snapshot->'metadata'->'tags') t WHERE"
          + " s.site_key=#{site} AND s.current_version_id IS NOT NULL")
  long tagsCount(String site);

  @Select(
      "SELECT min(t->>'name') AS name,t->>'slug' AS slug,count(*) AS count FROM publishing_sites s"
          + " JOIN publishing_posts p ON p.site_id=s.id JOIN publishing_versions v ON"
          + " v.id=p.current_version_id CROSS JOIN LATERAL"
          + " jsonb_array_elements(v.snapshot->'metadata'->'tags') t WHERE s.site_key=#{site} AND"
          + " s.current_version_id IS NOT NULL GROUP BY t->>'slug' ORDER BY t->>'slug' LIMIT"
          + " #{limit} OFFSET #{offset}")
  List<TagCount> tags(
      @Param("site") String site, @Param("limit") int limit, @Param("offset") long offset);

  @Select(
      "<script>SELECT"
          + " id,owner_id,site_id,source_document_id,revision,metadata::text,current_version_id,fixed_slug,published_at"
          + " FROM publishing_posts WHERE owner_id=#{owner} AND current_version_id IS NOT NULL AND"
          + " source_document_id IN <foreach collection='ids' item='id' open='(' separator=','"
          + " close=')'>#{id}</foreach></script>")
  List<PostRow> targets(@Param("owner") String owner, @Param("ids") List<String> ids);

  /**
   * 私有站点存储行。
   *
   * @param id               站点标识
   * @param ownerId          归属
   * @param revision         修订
   * @param draft            JSON资料
   * @param currentVersionId 当前公开版本
   */
  record SiteRow(String id, String ownerId, long revision, String draft, String currentVersionId) {}

  /**
   * 私有文章存储行。
   *
   * @param id               文章标识
   * @param ownerId          归属
   * @param siteId           所属站点
   * @param sourceDocumentId 来源
   * @param revision         修订
   * @param metadata         资料JSON
   * @param currentVersionId 公开指针
   * @param fixedSlug        固定路径
   * @param publishedAt      首次公开时刻
   */
  @Builder
  record PostRow(
      String id,
      String ownerId,
      String siteId,
      String sourceDocumentId,
      long revision,
      String metadata,
      String currentVersionId,
      String fixedSlug,
      Instant publishedAt) {}

  /**
   * 当前已公开版本存储结果。
   *
   * @param snapshot         不可变快照JSON
   * @param publishedAt      本版本时刻
   * @param firstPublishedAt 首次发布时刻
   */
  record PublishedRow(String snapshot, Instant publishedAt, Instant firstPublishedAt) {}

  /**
   * 幂等操作存储结果。
   *
   * @param requestHash 请求摘要
   * @param receipt     回执JSON
   */
  record OperationRow(String requestHash, String receipt) {}
}
