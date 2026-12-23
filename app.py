from flask import Flask, jsonify, request, send_from_directory
import sqlite3
import os

app = Flask(__name__)

# 專案資料夾位置
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "expenses.db")


# 連接資料庫
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


# 建立資料表
def init_db():
    conn = get_db()

    conn.execute("""
        CREATE TABLE IF NOT EXISTS expenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT NOT NULL,
            time TEXT NOT NULL,
            amount REAL NOT NULL,
            note TEXT
        )
    """)

    conn.execute("""
        CREATE TABLE IF NOT EXISTS no_expense_dates (
            date TEXT PRIMARY KEY
        )
    """)

    conn.commit()
    conn.close()


# 開啟首頁
@app.route("/")
def home():
    return send_from_directory(BASE_DIR, "index.html")


# 載入 CSS
@app.route("/style.css")
def style():
    return send_from_directory(BASE_DIR, "style.css")


# 載入 JavaScript
@app.route("/script.js")
def script():
    return send_from_directory(BASE_DIR, "script.js")


# 取得所有資料
@app.route("/api/data", methods=["GET"])
def get_data():
    conn = get_db()

    expenses = conn.execute(
        "SELECT * FROM expenses ORDER BY date DESC, time DESC, id DESC"
    ).fetchall()

    no_expense_dates = conn.execute(
        "SELECT date FROM no_expense_dates"
    ).fetchall()

    conn.close()

    return jsonify({
        "expenses": [dict(row) for row in expenses],
        "noExpenseDates": [row["date"] for row in no_expense_dates]
    })


# 新增消費紀錄
@app.route("/api/expenses", methods=["POST"])
def add_expense():
    data = request.get_json()

    if not data:
        return jsonify({"error": "沒有收到資料"}), 400

    date = data.get("date")
    time = data.get("time")
    amount = data.get("amount")
    note = data.get("note", "")

    if not date or time is None or amount is None:
        return jsonify({"error": "資料不完整"}), 400

    try:
        amount = float(amount)
    except (ValueError, TypeError):
        return jsonify({"error": "金額格式錯誤"}), 400

    if amount <= 0:
        return jsonify({"error": "金額必須大於 0"}), 400

    conn = get_db()

    conn.execute("""
        INSERT INTO expenses (date, time, amount, note)
        VALUES (?, ?, ?, ?)
    """, (date, time, amount, note))

    # 有消費紀錄時，取消同一天的無消費標記
    conn.execute(
        "DELETE FROM no_expense_dates WHERE date = ?",
        (date,)
    )

    conn.commit()
    conn.close()

    return jsonify({"message": "新增成功"})


# 修改消費紀錄
@app.route("/api/expenses/<int:expense_id>", methods=["PUT"])
def update_expense(expense_id):
    data = request.get_json()

    if not data:
        return jsonify({"error": "沒有收到資料"}), 400

    date = data.get("date")
    time = data.get("time")
    amount = data.get("amount")
    note = data.get("note", "")

    if not date or time is None or amount is None:
        return jsonify({"error": "資料不完整"}), 400

    try:
        amount = float(amount)
    except (ValueError, TypeError):
        return jsonify({"error": "金額格式錯誤"}), 400

    if amount <= 0:
        return jsonify({"error": "金額必須大於 0"}), 400

    conn = get_db()

    result = conn.execute("""
        UPDATE expenses
        SET date = ?, time = ?, amount = ?, note = ?
        WHERE id = ?
    """, (date, time, amount, note, expense_id))

    if result.rowcount == 0:
        conn.close()
        return jsonify({"error": "找不到這筆紀錄"}), 404

    conn.execute(
        "DELETE FROM no_expense_dates WHERE date = ?",
        (date,)
    )

    conn.commit()
    conn.close()

    return jsonify({"message": "修改成功"})


# 刪除消費紀錄
@app.route("/api/expenses/<int:expense_id>", methods=["DELETE"])
def delete_expense(expense_id):
    conn = get_db()

    result = conn.execute(
        "DELETE FROM expenses WHERE id = ?",
        (expense_id,)
    )

    conn.commit()
    conn.close()

    if result.rowcount == 0:
        return jsonify({"error": "找不到這筆紀錄"}), 404

    return jsonify({"message": "刪除成功"})


# 設定今日無消費
@app.route("/api/no-expense", methods=["POST"])
def add_no_expense():
    data = request.get_json()

    if not data or not data.get("date"):
        return jsonify({"error": "日期不完整"}), 400

    date = data["date"]

    conn = get_db()

    existing = conn.execute(
        "SELECT id FROM expenses WHERE date = ? LIMIT 1",
        (date,)
    ).fetchone()

    if existing:
        conn.close()
        return jsonify({"error": "該日期已有消費紀錄"}), 400

    conn.execute(
        "INSERT OR IGNORE INTO no_expense_dates (date) VALUES (?)",
        (date,)
    )

    conn.commit()
    conn.close()

    return jsonify({"message": "設定成功"})

# 開啟舊資料匯入頁面
@app.route("/migration")
def migration():
    return send_from_directory(BASE_DIR, "migration.html")


# 將舊版 localStorage 資料匯入 SQLite
@app.route("/api/import", methods=["POST"])
def import_data():
    data = request.get_json()

    if not isinstance(data, dict):
        return jsonify({"error": "資料格式錯誤"}), 400

    expenses_to_import = data.get("expenses", [])
    dates_to_import = data.get("noExpenseDates", [])

    if not isinstance(expenses_to_import, list) or not isinstance(dates_to_import, list):
        return jsonify({"error": "資料格式錯誤"}), 400

    conn = get_db()

    # 避免重複匯入
    existing_expenses = conn.execute(
        "SELECT COUNT(*) FROM expenses"
    ).fetchone()[0]

    existing_dates = conn.execute(
        "SELECT COUNT(*) FROM no_expense_dates"
    ).fetchone()[0]

    if existing_expenses > 0 or existing_dates > 0:
        conn.close()
        return jsonify({"error": "資料庫已有資料，為避免重複匯入，已停止操作。"}), 409

    try:
        for item in expenses_to_import:
            date = item.get("date")
            time = item.get("time")
            amount = float(item.get("amount", 0))
            note = item.get("note", "")

            if not date or time is None or amount <= 0:
                raise ValueError("消費紀錄內容不完整或金額錯誤")

            conn.execute("""
                INSERT INTO expenses (date, time, amount, note)
                VALUES (?, ?, ?, ?)
            """, (date, str(time), amount, str(note)))

        for date in dates_to_import:
            conn.execute(
                "INSERT OR IGNORE INTO no_expense_dates (date) VALUES (?)",
                (date,)
            )

        conn.commit()

    except (ValueError, TypeError, AttributeError) as error:
        conn.rollback()
        conn.close()
        return jsonify({"error": f"匯入失敗：{error}"}), 400

    conn.close()

    return jsonify({
        "message": "匯入成功",
        "expenses": len(expenses_to_import),
        "noExpenseDates": len(dates_to_import)
    })

# 啟動程式
if __name__ == "__main__":
    init_db()
    print("資料庫已準備完成！")
    print("請在瀏覽器開啟：http://127.0.0.1:5000")
    app.run(debug=False)