package com.anonymous.financemanager.webserver

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import java.io.File

// Expo owns initialization and migrations. Never create a second or partial
// schema when the phone is still starting up or restoring a backup.
class Database(context: Context) {
    val database = SQLiteDatabase.openDatabase(
        File(context.filesDir, "SQLite/FinanceManager.db").absolutePath,
        null, SQLiteDatabase.OPEN_READWRITE
    )

    init {
        try {
            database.setForeignKeyConstraintsEnabled(true)
            ensureSchema(database)
        } catch (e: Exception) {
            database.close()
            throw e
        }
    }

    fun ensureSchema(db: SQLiteDatabase) {
        db.rawQuery("SELECT MAX(version) FROM schema_version", null).use {
            check(it.moveToFirst() && it.getInt(0) == SCHEMA_VERSION) { "请先在手机完成账本升级" }
        }
    }

    companion object {
        const val SCHEMA_VERSION = 6
    }
}
