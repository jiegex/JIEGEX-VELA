package com.jiegex.vela.tv

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/** Private local metadata only. file_path is relative; source_id is an opaque local connection ID. */
class CloudMediaIndexDb(context: Context) : SQLiteOpenHelper(context.applicationContext, DATABASE_NAME, null, DATABASE_VERSION) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE cloud_media_index (id INTEGER PRIMARY KEY AUTOINCREMENT, source_id TEXT NOT NULL, provider_type TEXT NOT NULL, file_path TEXT NOT NULL, raw_filename TEXT NOT NULL, clean_title TEXT NOT NULL, en_title TEXT, release_year INTEGER, season INTEGER, episode INTEGER, resolution TEXT, video_dynamic_range TEXT, audio_tracks TEXT NOT NULL DEFAULT '', is_sample_or_trailer INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, UNIQUE(source_id, file_path))""")
        db.execSQL("CREATE INDEX idx_cloud_media_title ON cloud_media_index(clean_title, release_year)")
        db.execSQL("CREATE INDEX idx_cloud_media_episode ON cloud_media_index(clean_title, season, episode)")
        db.execSQL("CREATE INDEX idx_cloud_media_source ON cloud_media_index(source_id, updated_at)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { /* Additive migrations only. */ }
    fun upsert(sourceId:String,providerType:String,relativePath:String,rawFilename:String,cleanTitle:String,enTitle:String?,releaseYear:Int?,season:Int?,episode:Int?,resolution:String?,videoDynamicRange:String?,audioTracks:List<String>,isSampleOrTrailer:Boolean,updatedAt:Long) {
        require(sourceId.isNotBlank() && providerType.isNotBlank())
        require(relativePath.isNotBlank() && !relativePath.startsWith("/") && !relativePath.split('/').contains(".."))
        val values=ContentValues().apply { put("source_id",sourceId);put("provider_type",providerType);put("file_path",relativePath);put("raw_filename",rawFilename);put("clean_title",cleanTitle);put("en_title",enTitle);put("release_year",releaseYear);put("season",season);put("episode",episode);put("resolution",resolution);put("video_dynamic_range",videoDynamicRange);put("audio_tracks",audioTracks.joinToString(","));put("is_sample_or_trailer",if(isSampleOrTrailer)1 else 0);put("updated_at",updatedAt) }
        writableDatabase.insertWithOnConflict("cloud_media_index",null,values,SQLiteDatabase.CONFLICT_REPLACE)
    }
    fun indexedMediaCount(sourceId:String?=null):Int { val sql=if(sourceId==null)"SELECT COUNT(*) FROM cloud_media_index" else "SELECT COUNT(*) FROM cloud_media_index WHERE source_id = ?";readableDatabase.rawQuery(sql,if(sourceId==null)null else arrayOf(sourceId)).use { c->return if(c.moveToFirst())c.getInt(0) else 0 } }
    companion object { private const val DATABASE_NAME="vela-cloud-media-index.db";private const val DATABASE_VERSION=1 }
}
