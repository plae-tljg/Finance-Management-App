package com.anonymous.financemanager.webserver

import android.content.Context
import android.content.res.AssetManager
import android.database.DatabaseUtils
import android.net.wifi.WifiManager
import android.util.Log
import fi.iki.elonen.NanoHTTPD
import org.json.JSONArray
import org.json.JSONObject
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.net.NetworkInterface
import java.util.Collections
import java.util.Locale

/**
 * Embedded HTTP server that:
 *  1. Serves the Expo web bundle (`assets/web/...`) at `/`.
 *  2. Exposes a REST API under `/api/...` that proxies to the same SQLite DB
 *     that `expo-sqlite` uses on the device.
 *
 * Real-time edits from the browser show up immediately in the native app and
 * vice versa, because they share the same `FinanceManager.db` file on disk.
 */
class FinanceHttpServer(
    private val appContext: Context,
    private val port: Int = DEFAULT_PORT,
    private val pin: String? = null,
) : NanoHTTPD(port) {

    private val db = Database(appContext)
    private val writeLock = Any()
    private val connectionLog: ArrayDeque<ConnectionRecord> = ArrayDeque()
    private val maxLogEntries = 32
    private var activeConnections = 0

    data class ConnectionRecord(
        val timestampMs: Long,
        val method: String,
        val path: String,
        val status: Int,
        val remoteAddress: String?,
    )

    init {
        // NanoHTTPD defaults to listening on '0.0.0.0'; keep it.
        try {
            start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
        } catch (e: IOException) {
            db.database.close()
            throw e
        }
    }

    fun isRunning(): Boolean = isAlive

    fun snapshotLog(): List<ConnectionRecord> = synchronized(connectionLog) {
        connectionLog.toList()
    }

    fun activeConnectionCount(): Int = synchronized(connectionLog) { activeConnections }

    private fun record(method: String, path: String, status: Int, remote: String?) {
        synchronized(connectionLog) {
            activeConnections = (activeConnections + 1).coerceAtLeast(0)
            connectionLog.addLast(
                ConnectionRecord(System.currentTimeMillis(), method, path, status, remote),
            )
            while (connectionLog.size > maxLogEntries) connectionLog.removeFirst()
        }
    }

    private fun recordFinished() {
        synchronized(connectionLog) {
            activeConnections = (activeConnections - 1).coerceAtLeast(0)
        }
    }

    /**
     * Returns the local IPv4 address on the Wi-Fi interface, or null if
     * not connected.
     */
    fun localIpAddress(): String? {
        try {
            Collections.list(NetworkInterface.getNetworkInterfaces()).forEach { iface ->
                if (!iface.isUp || iface.isLoopback || iface.isVirtual) return@forEach
                if (!iface.name.lowercase(Locale.ROOT).contains("wlan") &&
                    !iface.name.lowercase(Locale.ROOT).contains("wifi") &&
                    !iface.name.lowercase(Locale.ROOT).contains("eth")
                ) return@forEach
                Collections.list(iface.inetAddresses).forEach { addr ->
                    if (addr is java.net.Inet4Address && !addr.isLoopbackAddress) {
                        return addr.hostAddress
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "localIpAddress enumeration failed: ${e.message}")
        }
        // Fallback: ask WifiManager.
        try {
            val wm = appContext.applicationContext
                .getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val ip = wm?.connectionInfo?.ipAddress ?: 0
            if (ip != 0) {
                return String.format(
                    Locale.US,
                    "%d.%d.%d.%d",
                    ip and 0xff,
                    ip shr 8 and 0xff,
                    ip shr 16 and 0xff,
                    ip shr 24 and 0xff,
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "WifiManager fallback failed: ${e.message}")
        }
        return null
    }

    override fun serve(session: IHTTPSession): Response {
        val uri = session.uri.trimEnd('/').ifEmpty { "/" }
        val method = session.method
        val remote = session.remoteIpAddress
        return try {
            val response = handleRequest(uri, method, session)
            record(method.toString(), uri, response.status.requestStatus, remote)
            response
        } catch (e: Exception) {
            Log.e(TAG, "Error serving $method $uri", e)
            val response = jsonResponse(500, JSONObject().apply {
                put("error", e.message ?: "internal_error")
            })
            record(method.toString(), uri, response.status.requestStatus, remote)
            response
        } finally {
            recordFinished()
        }
    }

    private fun handleRequest(uri: String, method: Method, session: IHTTPSession): Response {
        try {
            if (uri.startsWith("/api/") && (pin.isNullOrBlank() || session.headers["authorization"] != "Bearer $pin")) {
                return jsonResponse(401, JSONObject().put("error", "unauthorized"))
            }
            if (uri == "/api/health") {
                return jsonResponse(200, JSONObject().apply {
                    put("ok", true)
                    put("schemaVersion", Database.SCHEMA_VERSION)
                })
            }


            // Static files for the web SPA. We serve everything else from
            // APK assets.
            if (!uri.startsWith("/api/")) {
                return serveStatic(uri, session)
            }

            return when {
                uri == "/api/schema/status" -> handleSchemaStatus()

                uri == "/api/transactions" || uri == "/api/transactions/" ->
                    handleCollection(method, session, "transactions", TransactionColumnMap.ALL)
                uri.startsWith("/api/transactions/summary/by-category") ->
                    handleSummaryByCategory(session)
                uri.startsWith("/api/transactions/summary/by-budget") ->
                    handleSummaryByBudget(session)
                uri.startsWith("/api/transactions/summary/by-account") ->
                    handleSummaryByAccount(session)
                uri.startsWith("/api/transactions/") -> handleItem(
                    method, session, "transactions", TransactionColumnMap.ALL
                )

                uri == "/api/budgets" || uri == "/api/budgets/" ->
                    handleCollection(method, session, "budgets", TransactionColumnMap.BUDGETS)
                uri.startsWith("/api/budgets/") -> handleItem(
                    method, session, "budgets", TransactionColumnMap.BUDGETS
                )

                uri == "/api/budget-defaults" || uri == "/api/budget-defaults/" ->
                    handleCollection(method, session, "budget_defaults", TransactionColumnMap.BUDGET_DEFAULTS)
                uri.startsWith("/api/budget-defaults/") -> handleItem(
                    method, session, "budget_defaults", TransactionColumnMap.BUDGET_DEFAULTS
                )

                uri == "/api/categories" || uri == "/api/categories/" ->
                    handleCollection(method, session, "categories", TransactionColumnMap.CATEGORIES)
                uri.startsWith("/api/categories/") -> handleItem(
                    method, session, "categories", TransactionColumnMap.CATEGORIES
                )

                uri == "/api/accounts" || uri == "/api/accounts/" ->
                    handleCollection(method, session, "accounts", TransactionColumnMap.ACCOUNTS)
                uri.startsWith("/api/accounts/") -> handleItem(
                    method, session, "accounts", TransactionColumnMap.ACCOUNTS
                )

                uri == "/api/goals" || uri == "/api/goals/" ->
                    handleCollection(method, session, "goals", TransactionColumnMap.GOALS)
                uri.startsWith("/api/goals/") -> handleItem(
                    method, session, "goals", TransactionColumnMap.GOALS
                )

                uri == "/api/account-monthly-balances" || uri == "/api/account-monthly-balances/" ->
                    handleCollection(
                        method, session,
                        "account_monthly_balances", TransactionColumnMap.ACCOUNT_MONTHLY_BALANCES,
                    )
                uri.startsWith("/api/account-monthly-balances/totals") ->
                    handleMonthlyTotals(session)
                uri.startsWith("/api/account-monthly-balances/") -> handleItem(
                    method, session,
                    "account_monthly_balances", TransactionColumnMap.ACCOUNT_MONTHLY_BALANCES,
                )

                uri == "/api/ledger-activity" && method == Method.GET ->
                    jsonResponse(200, readRowsWithFilters("ledger_activity", emptyMap()))
                uri == "/api/budget-revisions" && method == Method.GET ->
                    jsonResponse(200, readRowsWithFilters("budget_revisions", session.parameters))
                uri == "/api/undo-import" && method == Method.POST ->
                    undoImport(readBody(session))
                uri == "/api/monthly-edits" && method == Method.POST -> {
                    val edits = readBody(session)
                    synchronized(writeLock) { monthlyEdits(edits) }
                }

                uri.startsWith("/api/reports/") -> handleReport(uri, session)

                else -> jsonResponse(404, JSONObject().apply { put("error", "not_found"); put("path", uri) })
            }
        } catch (e: org.json.JSONException) {
            return jsonResponse(400, JSONObject().put("error", "invalid_body"))
        } catch (e: IllegalArgumentException) {
            return jsonResponse(400, JSONObject().put("error", "invalid_parameters"))
        } catch (e: android.database.sqlite.SQLiteConstraintException) {
            return jsonResponse(409, JSONObject().put("error", "ledger_constraint"))
        } catch (e: Exception) {
            Log.e(TAG, "Error serving $method $uri", e)
            return jsonResponse(500, JSONObject().apply {
                put("error", e.message ?: "internal_error")
            })
        }
    }

    // -----------------------------------------------------------------
    // Static file serving
    // -----------------------------------------------------------------
    private fun serveStatic(uri: String, session: IHTTPSession): Response {
        val am: AssetManager = appContext.assets
        val path = if (uri == "/" || uri.isEmpty()) "web/index.html" else "web$uri"
        val candidate = if (path.endsWith(".html") || path.contains('.')) path else "$path.html"
        val isText = candidate.endsWith(".html") || candidate.endsWith(".js") ||
            candidate.endsWith(".css") || candidate.endsWith(".json") ||
            candidate.endsWith(".svg") || candidate.endsWith(".txt")
        return try {
            val input = am.open(candidate)
            val mime = mimeFor(candidate)
            val data = input.readBytes()
            input.close()
            if (isText) {
                newFixedLengthResponse(Response.Status.OK, mime, String(data, Charsets.UTF_8))
            } else {
                // Stream raw bytes for binary assets (TTF, GIF, PNG, WOFF...).
                // Routing through String() would corrupt them, breaking fonts
                // and breaking GIF/PNG rendering in the browser.
                newChunkedResponse(Response.Status.OK, mime, java.io.ByteArrayInputStream(data))
            }
        } catch (e: IOException) {
            // SPA fallback: serve index.html for unknown routes so client-side
            // routing works.
            try {
                val input = am.open("web/index.html")
                val data = input.readBytes()
                input.close()
                newFixedLengthResponse(
                    Response.Status.OK, "text/html",
                    String(data, Charsets.UTF_8),
                )
            } catch (e2: IOException) {
                newFixedLengthResponse(
                    Response.Status.NOT_FOUND, "text/plain",
                    "Not found: $uri",
                )
            }
        }
    }

    private fun mimeFor(path: String): String = when {
        path.endsWith(".html") -> "text/html"
        path.endsWith(".js") -> "application/javascript"
        path.endsWith(".css") -> "text/css"
        path.endsWith(".json") -> "application/json"
        path.endsWith(".png") -> "image/png"
        path.endsWith(".jpg") || path.endsWith(".jpeg") -> "image/jpeg"
        path.endsWith(".gif") -> "image/gif"
        path.endsWith(".svg") -> "image/svg+xml"
        path.endsWith(".ico") -> "image/x-icon"
        path.endsWith(".woff") -> "font/woff"
        path.endsWith(".woff2") -> "font/woff2"
        path.endsWith(".ttf") -> "font/ttf"
        else -> "application/octet-stream"
    }

    // -----------------------------------------------------------------
    // Schema endpoints
    // -----------------------------------------------------------------
    private fun handleSchemaStatus(): Response {
        val tables = JSONObject()
        synchronized(writeLock) {
            db.database.rawQuery(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
                null,
            ).use { c ->
                while (c.moveToNext()) {
                    val name = c.getString(0)
                    val cols = mutableListOf<String>()
                    db.database.rawQuery("PRAGMA table_info($name)", null).use { cc ->
                        while (cc.moveToNext()) cols.add(cc.getString(1))
                    }
                    tables.put(name, JSONArray(cols))
                }
            }
        }
        return jsonResponse(200, JSONObject().apply {
            put("schemaVersion", Database.SCHEMA_VERSION)
            put("tables", tables)
        })
    }

    // -----------------------------------------------------------------
    // Generic CRUD
    // -----------------------------------------------------------------
    private fun handleCollection(
        method: Method,
        session: IHTTPSession,
        table: String,
        cols: List<String>,
    ): Response {
        val params = session.parameters
        return when (method) {
            Method.GET -> {
                val rows = synchronized(writeLock) {
                    readRowsWithFilters(table, params)
                }
                jsonResponse(200, rows)
            }
            Method.POST -> {
                val obj = readBody(session)
                val row = synchronized(writeLock) {
                    val id = if (table == "account_monthly_balances") saveBalance(cols, obj)
                        else insertRow(table, cols, obj)
                    if (id == -1L) return jsonResponse(200, JSONObject().put("ignored", true))
                    db.database.rawQuery(
                        "SELECT * FROM $table WHERE id = ?",
                        arrayOf(id.toString()),
                    ).use { c -> if (c.moveToFirst()) cursorToJson(c) else JSONObject().put("id", id) }
                }
                jsonResponse(201, row)
            }
            else -> jsonResponse(405, JSONObject().apply { put("error", "method_not_allowed") })
        }
    }

    private fun handleItem(
        method: Method,
        session: IHTTPSession,
        table: String,
        cols: List<String>,
    ): Response {
        val parts = session.uri.removePrefix("/api/").split("/")
        if (parts.size < 2) return jsonResponse(400, JSONObject().apply { put("error", "missing_id") })
        val id = parts[1].toLongOrNull() ?: return jsonResponse(400, JSONObject().apply { put("error", "bad_id") })
        return when (method) {
            Method.GET -> {
                val row: JSONObject? = synchronized(writeLock) {
                    db.database.rawQuery(
                        "SELECT * FROM $table WHERE id = ?",
                        arrayOf(id.toString()),
                    ).use { c -> if (c.moveToFirst()) cursorToJson(c) else null }
                }
                if (row != null) jsonResponse(200, row) else jsonResponse(404, JSONObject().apply { put("error", "not_found") })
            }
            Method.PUT, Method.PATCH -> {
                val obj = readBody(session)
                val fields = cols.filter { it !in setOf("id", "source", "externalId", "batchId") && obj.has(it) }
                if (fields.isEmpty()) {
                    return jsonResponse(400, JSONObject().put("error", "no_editable_fields"))
                }
                val changed = synchronized(writeLock) {
                    updateRow(table, fields, id, obj)
                }
                if (changed == 0) return jsonResponse(404, JSONObject().put("error", "not_found"))
                jsonResponse(200, JSONObject().apply { put("id", id); put("ok", true) })
            }
            Method.DELETE -> {
                synchronized(writeLock) {
                    if (db.database.delete(table, "id = ?", arrayOf(id.toString())) == 0)
                        return jsonResponse(404, JSONObject().put("error", "not_found"))
                }
                jsonResponse(200, JSONObject().apply { put("id", id) })
            }
            else -> jsonResponse(405, JSONObject().apply { put("error", "method_not_allowed") })
        }
    }

    // Execute a whole form submission in a single transaction. Accept only
    // these two domain operations; no SQL or identifiers come from the client.
    private fun monthlyEdits(body: JSONObject): Response {
        val conn = db.database
        conn.beginTransaction()
        try {
            val balances = body.optJSONArray("balances")
            if (balances != null) {
                val year = body.getInt("year")
                val month = body.getInt("month")
                require(month in 1..12 && year in 1..9999)
                for (i in 0 until balances.length()) {
                    val edit = balances.getJSONObject(i)
                    val account = edit.getLong("accountId")
                    val key = arrayOf(account.toString(), year.toString(), month.toString())
                    val row = conn.rawQuery("""
                        SELECT m.id FROM accounts a LEFT JOIN account_monthly_balances m
                          ON a.id=m.accountId AND m.year=?2 AND m.month=?3
                        WHERE a.id=?1 AND a.trackingEnabled AND a.isActive
                    """.trimIndent(), key).use {
                        check(it.moveToFirst()) { "账户已停止对账" }
                        if (it.isNull(0)) null else it.getLong(0)
                    }
                    val values = JSONObject().put("accountId", account).put("year", year).put("month", month)
                    val fields = mutableListOf<String>()
                    for (part in listOf("opening", "closing")) {
                        if (row != null && !edit.has(part)) continue
                        val confirmed = !edit.isNull(part)
                        val value = if (confirmed) edit.getDouble(part) else 0.0
                        require(value.isFinite())
                        values.put("${part}Balance", value).put("${part}Confirmed", confirmed)
                        fields.add("${part}Balance")
                        fields.add("${part}Confirmed")
                    }
                    if (!edit.has("opening") && !edit.has("closing")) continue
                    if (row == null) insertRow("account_monthly_balances", TransactionColumnMap.ACCOUNT_MONTHLY_BALANCES, values)
                    else check(updateRow("account_monthly_balances", fields, row, values) == 1)
                }
            } else {
                val defaults = body.getJSONArray("defaults")
                for (i in 0 until defaults.length()) {
                    val edit = defaults.getJSONObject(i)
                    val category = edit.getLong("categoryId")
                    val amount = edit.getDouble("amount")
                    require(amount.isFinite() && amount >= 0)
                    if (edit.isNull("id")) {
                        if (amount > 0) insertRow("budget_defaults", TransactionColumnMap.BUDGET_DEFAULTS,
                            edit.put("period", "monthly"))
                    } else {
                        val id = edit.getLong("id")
                        val where = " WHERE id=? AND categoryId=?"
                        val sql = if (amount == 0.0) "DELETE FROM budget_defaults$where"
                            else "UPDATE budget_defaults SET amount=?, period='monthly', updatedAt=CURRENT_TIMESTAMP$where"
                        conn.compileStatement(sql).use {
                            var k = 1
                            if (amount > 0) it.bindDouble(k++, amount)
                            it.bindLong(k++, id)
                            it.bindLong(k, category)
                            check(it.executeUpdateDelete() == 1) { "预算默认值已变更，请刷新后重试" }
                        }
                    }
                }
            }
            conn.setTransactionSuccessful()
        } finally {
            conn.endTransaction()
        }
        return jsonResponse(200, JSONObject().put("ok", true))
    }

    private fun undoImport(obj: JSONObject): Response {
        val batch = obj.getString("batch")
        val count = obj.getInt("count")
        require(batch.isNotBlank() && count > 0)
        val changes = db.database.delete("transactions", """
            batchId=? AND source='image'
            AND NOT EXISTS (SELECT 1 FROM ledger_activity WHERE batchId=? AND action <> 'INSERT')
            AND (SELECT COUNT(*) FROM transactions WHERE batchId=? AND source='image')=CAST(? AS INTEGER)
        """.trimIndent(), arrayOf(batch, batch, batch, count.toString()))
        return jsonResponse(200, JSONObject().put("changes", changes))
    }

    private fun saveBalance(cols: List<String>, obj: JSONObject): Long {
        val conn = db.database
        conn.beginTransaction()
        try {
            val keys = listOf("accountId", "year", "month")
            val existing = conn.rawQuery(
                "SELECT id FROM account_monthly_balances WHERE accountId=? AND year=? AND month=?",
                keys.map { obj.getInt(it).toString() }.toTypedArray()
            ).use { if (it.moveToFirst()) it.getLong(0) else null }
            val id = when {
                existing == null -> insertRow("account_monthly_balances", cols, obj)
                obj.optBoolean("onlyIfMissing") -> -1L
                else -> {
                    updateRow("account_monthly_balances", cols.filter { it !in keys && obj.has(it) }, existing, obj)
                    existing
                }
            }
            conn.setTransactionSuccessful()
            return id
        } finally {
            conn.endTransaction()
        }
    }

    // -----------------------------------------------------------------
    // Summary endpoints
    // -----------------------------------------------------------------
    private fun handleSummaryByCategory(session: IHTTPSession): Response {
        val (start, end) = dateRange(session)
        return jsonResponse(200, synchronized(writeLock) {
            val arr = JSONArray()
            db.database.rawQuery(
                """
                SELECT t.categoryId, COALESCE(c.name, '转账手续费') AS categoryName,
                       COALESCE(SUM(CASE WHEN t.type='transfer' THEN t.fee ELSE t.amount END), 0) AS total, COUNT(*) AS cnt
                FROM transactions t
                LEFT JOIN categories c ON t.categoryId = c.id
                WHERE t.date BETWEEN ? AND ? AND (t.type <> 'transfer' OR t.fee > 0)
                GROUP BY t.categoryId, categoryName
                ORDER BY total DESC
                """.trimIndent(),
                arrayOf(start, end),
            ).use { c ->
                while (c.moveToNext()) {
                    val obj = JSONObject()
                    obj.put("categoryId", c.getLong(0))
                    obj.put("categoryName", c.getString(1))
                    obj.put("total", c.getDouble(2))
                    obj.put("count", c.getInt(3))
                    arr.put(obj)
                }
            }
            arr
        })
    }

    private fun handleSummaryByBudget(session: IHTTPSession): Response {
        val (start, end) = dateRange(session)
        return jsonResponse(200, synchronized(writeLock) {
            val arr = JSONArray()
            db.database.rawQuery(
                """
                SELECT b.id AS budgetId, b.name AS budgetName,
                       COALESCE(SUM(t.amount), 0) AS totalSpent,
                       b.amount AS budgetAmount,
                       CASE WHEN COALESCE(SUM(t.amount), 0) > b.amount THEN 1 ELSE 0 END AS isExceeded
                FROM budgets b
                LEFT JOIN transactions t ON b.id = t.budgetId
                WHERE t.date BETWEEN ? AND ?
                GROUP BY b.id, b.name, b.amount
                """.trimIndent(),
                arrayOf(start, end),
            ).use { c ->
                while (c.moveToNext()) {
                    val obj = JSONObject()
                    obj.put("budgetId", c.getLong(0))
                    obj.put("budgetName", c.getString(1))
                    obj.put("totalSpent", c.getDouble(2))
                    obj.put("budgetAmount", c.getDouble(3))
                    obj.put("isExceeded", c.getInt(4))
                    arr.put(obj)
                }
            }
            arr
        })
    }

    private fun handleSummaryByAccount(session: IHTTPSession): Response {
        val (start, end) = dateRange(session)
        return jsonResponse(200, synchronized(writeLock) {
            val arr = JSONArray()
            db.database.rawQuery(
                """
                SELECT t.accountId,
                       COALESCE(a.name, '') AS accountName,
                       COALESCE(a.icon, '') AS accountIcon,
                       COALESCE(a.color, '') AS accountColor,
                       COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount ELSE 0 END), 0) AS totalIncome,
                       COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount ELSE t.fee END), 0) AS totalExpense,
                       COUNT(*) AS cnt
                FROM transactions t
                LEFT JOIN accounts a ON t.accountId = a.id
                WHERE t.date BETWEEN ? AND ?
                GROUP BY t.accountId, accountName, accountIcon, accountColor
                """.trimIndent(),
                arrayOf(start, end),
            ).use { c ->
                while (c.moveToNext()) {
                    val obj = JSONObject()
                    obj.put("accountId", c.getLong(0))
                    obj.put("accountName", c.getString(1))
                    obj.put("accountIcon", c.getString(2))
                    obj.put("accountColor", c.getString(3))
                    obj.put("totalIncome", c.getDouble(4))
                    obj.put("totalExpense", c.getDouble(5))
                    obj.put("transactionCount", c.getInt(6))
                    arr.put(obj)
                }
            }
            arr
        })
    }

    private fun handleMonthlyTotals(session: IHTTPSession): Response {
        val year = session.parameters["year"]?.firstOrNull()?.toIntOrNull() ?: 0
        val month = session.parameters["month"]?.firstOrNull()?.toIntOrNull() ?: 0
        return jsonResponse(200, synchronized(writeLock) {
            val cursor = db.database.rawQuery(
                """
                SELECT COALESCE(SUM(CASE WHEN openingConfirmed THEN openingBalance END), 0) AS op,
                       COALESCE(SUM(CASE WHEN closingConfirmed THEN closingBalance END), 0) AS cl
                FROM account_monthly_balances m JOIN accounts a ON a.id=m.accountId
                WHERE year = ? AND month = ? AND a.trackingEnabled AND a.isActive
                """.trimIndent(),
                arrayOf(year.toString(), month.toString()),
            )
            cursor.use {
                it.moveToFirst()
                JSONObject().apply {
                    put("openingBalance", it.getDouble(0))
                    put("closingBalance", it.getDouble(1))
                }
            }
        })
    }

    // -----------------------------------------------------------------
    // Reports
    // -----------------------------------------------------------------
    private fun handleReport(uri: String, session: IHTTPSession): Response {
        return when {
            uri.startsWith("/api/reports/weekly-expenses") -> {
                val labels = arrayOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
                val totals = DoubleArray(7)
                synchronized(writeLock) {
                    val cal = java.util.Calendar.getInstance()
                    cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
                    cal.set(java.util.Calendar.MINUTE, 0)
                    cal.set(java.util.Calendar.SECOND, 0)
                    cal.set(java.util.Calendar.MILLISECOND, 0)
                    // ISO: Monday = 1
                    val dow = (cal.get(java.util.Calendar.DAY_OF_WEEK) + 5) % 7
                    cal.add(java.util.Calendar.DAY_OF_YEAR, -dow)
                    for (i in 0..6) {
                        val start = cal.timeInMillis
                        cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
                        val end = cal.timeInMillis
                        val cursor = db.database.rawQuery(
                            "SELECT COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE fee END), 0) FROM transactions WHERE date >= ? AND date < ?",
                            arrayOf(isoDate(start), isoDate(end)),
                        )
                        cursor.use {
                            if (it.moveToFirst()) totals[i] = it.getDouble(0)
                        }
                    }
                }
                jsonResponse(200, JSONObject().apply {
                    put("labels", JSONArray(labels.toList()))
                    put("totals", JSONArray(totals.toList()))
                })
            }
            uri.startsWith("/api/reports/cashflow") -> {
                val params = session.parameters
                val from = params["from"]?.firstOrNull() ?: "1970-01-01"
                val to = params["to"]?.firstOrNull() ?: "2999-12-31"
                synchronized(writeLock) {
                    val cursor = db.database.rawQuery(
                        """
                        SELECT
                          COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE 0 END), 0) AS income,
                          COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE fee END), 0) AS expense
                        FROM transactions WHERE date BETWEEN ? AND ?
                        """.trimIndent(),
                        arrayOf(from, to),
                    )
                    cursor.use {
                        it.moveToFirst()
                        val income = it.getDouble(0)
                        val expense = it.getDouble(1)
                        jsonResponse(200, JSONObject().apply {
                            put("income", income)
                            put("expense", expense)
                            put("net", income - expense)
                        })
                    }
                }
            }
            uri.startsWith("/api/reports/yearly-summary") -> {
                val year = session.parameters["year"]?.firstOrNull()?.toIntOrNull() ?: 0
                synchronized(writeLock) {
                    val arr = JSONArray()
                    for (month in 1..12) {
                        val cursor = db.database.rawQuery(
                            """
                            SELECT
                              COALESCE(SUM(CASE WHEN type='income' THEN amount ELSE 0 END), 0),
                              COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE fee END), 0)
                            FROM transactions
                            WHERE strftime('%Y', date) = ? AND CAST(strftime('%m', date) AS INTEGER) = ?
                            """.trimIndent(),
                            arrayOf(year.toString(), month.toString()),
                        )
                        cursor.use {
                            it.moveToFirst()
                            val income = it.getDouble(0)
                            val expense = it.getDouble(1)
                            arr.put(JSONObject().apply {
                                put("month", month)
                                put("income", income)
                                put("expense", expense)
                                put("net", income - expense)
                            })
                        }
                    }
                    jsonResponse(200, arr)
                }
            }
            else -> jsonResponse(404, JSONObject().apply { put("error", "not_found") })
        }
    }

    // -----------------------------------------------------------------
    // SQL helpers
    // -----------------------------------------------------------------
    private fun readRowsWithFilters(
        table: String,
        params: Map<String, List<String>>,
    ): JSONArray {
        val where = mutableListOf<String>()
        val args = mutableListOf<String>()
        for ((key, values) in params) {
            val v = values.firstOrNull() ?: continue
            if (key == "withCategory") continue
            val col = when (key) {
                "categoryId", "budgetId", "accountId", "id", "year", "month" -> key
                "startDate" -> "date"
                "endDate" -> "date"
                "type" -> "type"
                else -> continue
            }
            when (key) {
                "startDate" -> { where.add("$col >= ?"); args.add(v) }
                "endDate" -> {
                    val op = if (params.containsKey("startDate")) "<" else "<="
                    where.add("$col $op ?"); args.add(v)
                }
                else -> { where.add("$col = ?"); args.add(v) }
            }
        }
        val sql = buildString {
            when {
                table == "transactions" && params.containsKey("withCategory") -> append("""
                    SELECT *, (SELECT name FROM categories WHERE id=transactions.categoryId) AS categoryName,
                    (SELECT icon FROM categories WHERE id=transactions.categoryId) AS categoryIcon,
                    (SELECT name FROM accounts WHERE id=transactions.accountId) AS accountName,
                    (SELECT icon FROM accounts WHERE id=transactions.accountId) AS accountIcon,
                    (SELECT color FROM accounts WHERE id=transactions.accountId) AS accountColor FROM transactions
                """.trimIndent())
                table == "budget_defaults" || (table == "budgets" && params.containsKey("withCategory")) ->
                    append("""SELECT *, (SELECT name FROM categories WHERE id=$table.categoryId) AS categoryName,
                    (SELECT icon FROM categories WHERE id=$table.categoryId) AS categoryIcon,
                    (SELECT type FROM categories WHERE id=$table.categoryId) AS categoryType FROM $table""")
                else -> append("SELECT * FROM ").append(table)
            }
            if (where.isNotEmpty()) {
                append(" WHERE ").append(where.joinToString(" AND "))
            }
            when (table) {
                "transactions" -> {
                    append(" ORDER BY date DESC, id DESC")
                    params["limit"]?.firstOrNull()?.toIntOrNull()?.let { append(" LIMIT ${it.coerceIn(1, 200)}") }
                }
                "ledger_activity" -> append(" ORDER BY id DESC LIMIT 200")
                "budget_revisions" -> append(" ORDER BY id DESC")
                "budgets" -> append(" ORDER BY month DESC, categoryId, id")
                "categories", "accounts" -> append(" ORDER BY sortOrder, id")
            }
        }
        val arr = JSONArray()
        val cursor = db.database.rawQuery(sql, args.toTypedArray())
        cursor.use {
            while (it.moveToNext()) arr.put(cursorToJson(it))
        }
        return arr
    }

    private fun insertRow(table: String, cols: List<String>, obj: JSONObject): Long {
        val insertCols = cols.filter { obj.has(it) && it != "id" }
        val placeholders = insertCols.joinToString(",") { "?" }
        val values = insertCols.map { col -> jsonValueToDb(obj.opt(col)) }
        val sql = "INSERT INTO $table (${insertCols.joinToString(",")}) VALUES ($placeholders)"
        return db.database.compileStatement(sql).use { stmt ->
            values.forEachIndexed { i, v -> DatabaseUtils.bindObjectToProgram(stmt, i + 1, v) }
            stmt.executeInsert()
        }
    }

    private fun updateRow(table: String, fields: List<String>, id: Long, obj: JSONObject): Int {
        val sets = fields.joinToString(",") { "$it = ?" }
        val timestamp = ", updatedAt = CURRENT_TIMESTAMP"
        val sql = "UPDATE $table SET $sets$timestamp WHERE id = ?"
        return db.database.compileStatement(sql).use { stmt ->
            fields.forEachIndexed { i, col ->
                DatabaseUtils.bindObjectToProgram(stmt, i + 1, jsonValueToDb(obj.opt(col)))
            }
            stmt.bindLong(fields.size + 1, id)
            stmt.executeUpdateDelete()
        }
    }

    private fun jsonValueToDb(v: Any?): Any? = when (v) {
        null, JSONObject.NULL -> null
        is Boolean -> if (v) 1 else 0
        else -> v
    }

    private fun cursorToJson(cursor: android.database.Cursor): JSONObject {
        val obj = JSONObject()
        for (i in 0 until cursor.columnCount) {
            val name = cursor.getColumnName(i)
            val value: Any? = when (cursor.getType(i)) {
                android.database.Cursor.FIELD_TYPE_NULL -> null
                android.database.Cursor.FIELD_TYPE_INTEGER -> cursor.getLong(i)
                android.database.Cursor.FIELD_TYPE_FLOAT -> cursor.getDouble(i)
                android.database.Cursor.FIELD_TYPE_STRING -> cursor.getString(i)
                android.database.Cursor.FIELD_TYPE_BLOB -> null
                else -> null
            }
            obj.put(name, value ?: JSONObject.NULL)
        }
        return obj
    }

    private fun dateRange(session: IHTTPSession): Pair<String, String> {
        val params = session.parameters
        val start = params["startDate"]?.firstOrNull() ?: "1970-01-01"
        val end = params["endDate"]?.firstOrNull() ?: "2999-12-31"
        return start to end
    }

    // NanoHTTPD's parseBody treats PUT as a file and can decode POST as
    // Latin-1. All ledger requests are bounded UTF-8 JSON.
    private fun readBody(session: IHTTPSession): JSONObject {
        val size = session.headers["content-length"]?.toIntOrNull() ?: 0
        require(size in 1..1_048_576)
        val bytes = ByteArray(size)
        DataInputStream(session.inputStream).readFully(bytes)
        return JSONObject(String(bytes, Charsets.UTF_8))
    }

    private fun isoDate(millis: Long): String {
        val df = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US)
        return df.format(java.util.Date(millis))
    }

    private fun jsonResponse(code: Int, body: Any): Response {
        val text = when (body) {
            is JSONObject -> body.toString()
            is JSONArray -> body.toString()
            else -> body.toString()
        }
        return newFixedLengthResponse(
            Response.Status.lookup(code) ?: Response.Status.OK,
            "application/json",
            text,
        ).apply { addHeader("Cache-Control", "no-store") }
    }

    override fun stop() {
        super.stop()
        db.database.close()
    }

    companion object {
        const val DEFAULT_PORT = 8080
        private const val TAG = "FMHttpServer"
    }
}

// Column lists matching the JS schemas
private object TransactionColumnMap {
    val ALL = listOf(
        "name", "description", "amount", "categoryId", "budgetId",
        "accountId", "date", "type", "paymentMethod", "toAccountId", "fee", "source", "externalId", "batchId",
    )
    val BUDGETS = listOf(
        "name", "description", "categoryId", "accountId", "amount",
        "period", "startDate", "endDate", "month", "isRegular", "isBudgetExceeded",
    )
    val BUDGET_DEFAULTS = listOf("categoryId", "amount", "period")
    val CATEGORIES = listOf("name", "icon", "type", "sortOrder", "isDefault", "isActive")
    val ACCOUNTS = listOf("name", "type", "icon", "color", "isActive", "sortOrder", "trackingEnabled")
    val GOALS = listOf(
        "name", "targetAmount", "currentAmount", "deadline",
        "icon", "color", "isCompleted", "isActive",
    )
    val ACCOUNT_MONTHLY_BALANCES = listOf(
        "accountId", "year", "month", "openingBalance", "closingBalance",
        "openingConfirmed", "closingConfirmed",
    )
}
