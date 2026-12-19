import datetime
import os

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), '.env'))
import math
import re
import time
from concurrent.futures import ProcessPoolExecutor, as_completed

import pymysql
import pyodbc

MARIADB_CONFIG = {
    "host": "mariadb",
    "port": 3306,
    "user": "moodleuser_v2",
    "password": os.environ.get("MARIADB_PASSWORD", ""),
    "database": "moodledb_v2",
    "charset": "utf8mb4",
}

MSSQL_CONN_STR = (
    "DRIVER={ODBC Driver 18 for SQL Server};"
    "SERVER=sqlserver,1433;"
    "DATABASE=lms_datawarehouse_v2;"
    "UID=sa;"
    "PWD=" + os.environ.get("MSSQL_PASSWORD", "") + ";"
    "TrustServerCertificate=yes;"
    "Connection Timeout=30;"
)

VN_TZ = datetime.timezone(datetime.timedelta(hours=7), "Asia/Ho_Chi_Minh")
RUN_STARTED = None


def fmt_duration(sec):
    sec = float(sec)
    if sec < 60:
        return f"{sec:.1f}s"
    m, s = divmod(int(sec), 60)
    h, m = divmod(m, 60)
    return f"{h}h {m:02d}p {s:02d}s" if h else f"{m}p {s:02d}s"


def run_step(name, fn, *args):
    print(f"Äang cháº¡y {name}...", flush=True)
    t0 = time.perf_counter()
    count = fn(*args)
    print(f"{name}: {count} dÃ²ng ({fmt_duration(time.perf_counter() - t0)})", flush=True)


def get_mariadb_conn():
    return pymysql.connect(**MARIADB_CONFIG, cursorclass=pymysql.cursors.DictCursor)


def get_mssql_conn():
    return pyodbc.connect(MSSQL_CONN_STR)


def ensure_mariadb(m_conn):
    try:
        m_conn.ping(reconnect=False)
    except Exception:
        m_conn.connect()


def fetch_mariadb(m_conn, sql_query, params=None):
    ensure_mariadb(m_conn)
    with m_conn.cursor() as cursor:
        cursor.execute(sql_query, params)
        return cursor.fetchall()


def stream_mariadb(m_conn, sql_query, chunk_size=10000):
    ensure_mariadb(m_conn)
    with m_conn.cursor(pymysql.cursors.SSDictCursor) as cursor:
        cursor.execute(sql_query)
        while True:
            chunk = cursor.fetchmany(chunk_size)
            if not chunk:
                break
            yield from chunk


def ts_to_dt(ts):
    if not ts or ts <= 0:
        return None
    try:
        return datetime.datetime.fromtimestamp(ts, tz=VN_TZ).replace(tzinfo=None)
    except Exception:
        return None


def ts_to_datekey(ts):
    dt = ts_to_dt(ts)
    return int(dt.strftime("%Y%m%d")) if dt else None


def calculate_letter_grade(score_10):
    if score_10 >= 8.5:
        return "A", "Xuáº¥t sáº¯c"
    if score_10 >= 7.0:
        return "B", "KhÃ¡"
    if score_10 >= 5.5:
        return "C", "Trung bÃ¬nh"
    if score_10 >= 4.0:
        return "D", "Trung bÃ¬nh yáº¿u"
    return "F", "KÃ©m (Rá»›t mÃ´n)"


def grade_to_scale10(raw_val, max_val):
    raw_grade = float(raw_val) if raw_val is not None else None
    max_grade = float(max_val or 0)
    if raw_grade is None or max_grade <= 0 or raw_grade < 0 or raw_grade > max_grade:
        return raw_grade, max_grade, None, None, None, 0
    scaled = (raw_grade / max_grade) * 10.0
    letter, classification = calculate_letter_grade(scaled)
    grade_10 = math.floor(scaled * 100 + 1e-9) / 100
    is_passed = 1 if letter != "F" else 0
    return raw_grade, max_grade, grade_10, letter, classification, is_passed


def staging_load(s_conn, stg_table, insert_cols, rows, chunk_size=10000):
    placeholders = ", ".join(["?"] * len(insert_cols))
    col_list = ", ".join(insert_cols)
    insert_sql = f"INSERT INTO {stg_table} ({col_list}) VALUES ({placeholders});"

    cur = s_conn.cursor()
    cur.fast_executemany = True
    cur.execute(f"TRUNCATE TABLE {stg_table};")

    total = 0
    chunk = []
    for row in rows:
        chunk.append(row)
        if len(chunk) >= chunk_size:
            cur.executemany(insert_sql, chunk)
            total += len(chunk)
            chunk.clear()
    if chunk:
        cur.executemany(insert_sql, chunk)
        total += len(chunk)

    s_conn.commit()
    return total


def staging_merge(s_conn, stg_table, target_table, key_cols, insert_cols, update_cols):
    keys = [key_cols] if isinstance(key_cols, str) else list(key_cols)
    col_list = ", ".join(insert_cols)
    set_clause = ", ".join(f"{c} = source.{c}" for c in update_cols)
    values_clause = ", ".join(f"source.{c}" for c in insert_cols)
    on_clause = " AND ".join(f"target.{c} = source.{c}" for c in keys)

    cur = s_conn.cursor()
    try:
        cur.execute(
            f"""MERGE {target_table} AS target
                USING {stg_table} AS source
                ON {on_clause}
                WHEN MATCHED THEN
                    UPDATE SET {set_clause}
                WHEN NOT MATCHED THEN
                    INSERT ({col_list}) VALUES ({values_clause});"""
        )
        s_conn.commit()
    except Exception:
        s_conn.rollback()
        raise


def sync_via_staging(s_conn, stg_table, target_table, key_cols, insert_cols, rows, update_cols=None, delete_stale=False):
    if update_cols is None:
        keys = {key_cols} if isinstance(key_cols, str) else set(key_cols)
        update_cols = [c for c in insert_cols if c not in keys]

    total = staging_load(s_conn, stg_table, insert_cols, rows)
    if total == 0:
        print(f"  Cáº¢NH BÃO: {target_table} extract rá»—ng â€” bá» qua, giá»¯ dá»¯ liá»‡u cÅ©.", flush=True)
        return 0
    staging_merge(s_conn, stg_table, target_table, key_cols, insert_cols, update_cols)

    if delete_stale:
        cur = s_conn.cursor()
        cur.execute(f"DELETE FROM {target_table} WHERE LastUpdated < ?;", RUN_STARTED)
        s_conn.commit()

    return total


def sync_dim_users(m_conn, s_conn):
    rows = fetch_mariadb(m_conn, """
        SELECT
            u.id AS SourceUserID,
            u.username AS Username,
            u.password AS PasswordHash,
            u.idnumber AS IdNumber,
            TRIM(CONCAT(u.lastname, ' ', u.firstname)) AS FullName,
            u.email AS Email,
            u.department AS Department,
            u.institution AS Institution,
            u.suspended AS IsSuspended,
            u.timecreated AS TimeCreated,
            CASE
                WHEN EXISTS (
                    SELECT 1 FROM role_assignments ra1 JOIN role r1 ON ra1.roleid = r1.id
                    WHERE ra1.userid = u.id AND r1.shortname = 'student'
                )
                AND NOT EXISTS (
                    SELECT 1 FROM role_assignments ra2 JOIN role r2 ON ra2.roleid = r2.id
                    WHERE ra2.userid = u.id AND r2.shortname IN ('manager','coursecreator','editingteacher','teacher','low_dlu','high_dlu','quanlyhethong','quanlynguoidung')
                )
                THEN 1 ELSE 0
            END AS IsStudent
        FROM user u
        WHERE u.deleted = 0 AND u.id > 1;
    """)
    insert_cols = [
        "SourceUserID", "Username", "PasswordHash", "IdNumber",
        "FullName", "Email", "Department", "Institution",
        "IsSuspended", "IsStudent", "CreatedAt",
    ]
    batch = [
        (
            r["SourceUserID"], r["Username"], r["PasswordHash"], r["IdNumber"],
            r["FullName"], r["Email"], r["Department"], r["Institution"],
            int(r["IsSuspended"]), int(r["IsStudent"]), ts_to_dt(r["TimeCreated"]),
        )
        for r in rows
    ]
    return sync_via_staging(
        s_conn, "stag_Dim_User", "Dim_User", "SourceUserID",
        insert_cols, batch, update_cols=[c for c in insert_cols if c != "CreatedAt"],
    )


def sync_dim_courses(m_conn, s_conn):
    rows = fetch_mariadb(m_conn, """
        SELECT id AS SourceCourseID, fullname AS CourseName, shortname AS CourseShortName,
               idnumber AS CourseCode, startdate AS StartDate, enddate AS EndDate
        FROM course WHERE id > 1;
    """)
    insert_cols = [
        "SourceCourseID", "CourseName", "CourseShortName",
        "CourseCode", "StartDate", "EndDate",
    ]
    batch = [
        (
            r["SourceCourseID"], r["CourseName"], r["CourseShortName"],
            r["CourseCode"], ts_to_dt(r["StartDate"]), ts_to_dt(r["EndDate"]),
        )
        for r in rows
    ]
    return sync_via_staging(
        s_conn, "stag_Dim_Course", "Dim_Course", "SourceCourseID",
        insert_cols, batch, update_cols=insert_cols,
    )


def sync_dim_quizzes(m_conn, s_conn):
    cur = s_conn.cursor()
    cur.execute("SELECT SourceCourseID, CourseKey FROM Dim_Course")
    course_map = dict(cur.fetchall())

    rows = fetch_mariadb(m_conn, """
        SELECT q.id AS SourceQuizID, q.course AS SourceCourseID, q.name AS QuizName,
               q.timeopen AS TimeOpen, q.timeclose AS TimeClose,
               q.timelimit AS TimeLimitSeconds, q.grade AS MaxGrade,
               CASE WHEN EXISTS (
                   SELECT 1 FROM grade_items gi
                   WHERE gi.itemmodule = 'quiz' AND gi.iteminstance = q.id
               ) THEN 1 ELSE 0 END AS HasGradeItem
        FROM quiz q;
    """)
    insert_cols = [
        "SourceQuizID", "CourseKey", "QuizName", "TimeOpen",
        "TimeClose", "TimeLimitMinutes", "MaxGrade", "HasGradeItem",
    ]
    batch = [
        (
            r["SourceQuizID"], course_map[r["SourceCourseID"]], r["QuizName"],
            ts_to_dt(r["TimeOpen"]), ts_to_dt(r["TimeClose"]),
            (r["TimeLimitSeconds"] or 0) // 60,
            float(r["MaxGrade"]) if r["MaxGrade"] and float(r["MaxGrade"]) > 0 else None,
            int(r["HasGradeItem"]),
        )
        for r in rows
        if r["SourceCourseID"] in course_map
    ]
    return sync_via_staging(
        s_conn, "stag_Dim_Quiz", "Dim_Quiz", "SourceQuizID",
        insert_cols, batch, update_cols=insert_cols,
    )


def sync_dim_assigns(m_conn, s_conn):
    cur = s_conn.cursor()
    cur.execute("SELECT SourceCourseID, CourseKey FROM Dim_Course")
    course_map = dict(cur.fetchall())

    rows = fetch_mariadb(m_conn, """
        SELECT a.id AS SourceAssignID, a.course AS SourceCourseID, a.name AS AssignName,
               a.allowsubmissionsfromdate AS AllowFromDate, a.duedate AS DueDate,
               a.grade AS MaxGrade, a.teamsubmission AS IsGroupAssign,
               CASE WHEN cm.instance IS NULL THEN 1 ELSE cm.IsVisible END AS IsVisible
        FROM assign a
        LEFT JOIN (
            SELECT cmi.instance, cmi.course,
                   CASE
                       WHEN MAX(CASE WHEN cmi.visible = 1 THEN 1 ELSE 0 END) = 0 THEN 0
                       WHEN MAX(CASE WHEN COALESCE(csi.visible, 1) = 1 THEN 1 ELSE 0 END) = 0 THEN 0
                       WHEN MAX(CASE WHEN COALESCE(csi.availability, '') LIKE '%"type":"group"%' THEN 1 ELSE 0 END) = 1 THEN NULL
                       ELSE 1
                   END AS IsVisible
            FROM course_modules cmi
            JOIN modules m ON cmi.module = m.id AND m.name = 'assign'
            LEFT JOIN course_sections csi ON csi.id = cmi.section
            GROUP BY cmi.instance, cmi.course
        ) cm ON cm.instance = a.id AND cm.course = a.course;
    """)
    insert_cols = [
        "SourceAssignID", "CourseKey", "AssignName",
        "AllowFromDate", "DueDate", "MaxGrade", "IsGroupAssign", "IsVisible",
    ]
    batch = [
        (
            r["SourceAssignID"], course_map[r["SourceCourseID"]], r["AssignName"],
            ts_to_dt(r["AllowFromDate"]), ts_to_dt(r["DueDate"]),
            float(r["MaxGrade"]) if r["MaxGrade"] and float(r["MaxGrade"]) > 0 else None,
            int(r["IsGroupAssign"]), r["IsVisible"],
        )
        for r in rows
        if r["SourceCourseID"] in course_map
    ]
    return sync_via_staging(
        s_conn, "stag_Dim_Assign", "Dim_Assign", "SourceAssignID",
        insert_cols, batch, update_cols=insert_cols,
    )


def sync_fact_enrollments(m_conn, s_conn, user_map, course_map):
    sql_extract = """
        SELECT ue.userid AS SourceUserID, e.courseid AS SourceCourseID,
               MAX(ue.id) AS SourceEnrollmentID,
               MAX(CASE WHEN ue.status = 0
                          AND (ue.timestart = 0 OR ue.timestart <= UNIX_TIMESTAMP())
                          AND (ue.timeend = 0 OR ue.timeend > UNIX_TIMESTAMP())
                        THEN 1 ELSE 0 END) AS IsActive,
               SUM(CASE WHEN ue.status = 0 THEN 1 ELSE 0 END) AS ActiveRows,
               CASE WHEN SUM(CASE WHEN ue.timestart = 0 THEN 1 ELSE 0 END) > 0 THEN 0
                    ELSE MIN(CASE WHEN ue.timestart > 0 THEN ue.timestart ELSE NULL END) END AS TimeStart,
               CASE WHEN SUM(CASE WHEN ue.timeend = 0 THEN 1 ELSE 0 END) > 0 THEN 0
                    ELSE MIN(CASE WHEN ue.timeend > 0 THEN ue.timeend ELSE NULL END) END AS TimeEnd
        FROM user_enrolments ue
        JOIN enrol e ON ue.enrolid = e.id
        GROUP BY ue.userid, e.courseid;
    """

    def rows():
        for r in stream_mariadb(m_conn, sql_extract):
            user_key = user_map.get(r["SourceUserID"])
            course_key = course_map.get(r["SourceCourseID"])
            if not user_key or not course_key:
                continue
            is_active = int(r["IsActive"] or 0)
            status = "active" if is_active else "expired" if r["ActiveRows"] else "suspended"
            yield (
                r["SourceEnrollmentID"], user_key, course_key, status,
                ts_to_dt(r["TimeStart"]), ts_to_dt(r["TimeEnd"]), is_active, RUN_STARTED,
            )

    insert_cols = [
        "SourceEnrollmentID", "UserKey", "CourseKey", "EnrollmentStatus",
        "TimeStart", "TimeEnd", "IsActive", "LastUpdated",
    ]
    return sync_via_staging(
        s_conn, "stag_Fact_Enrollment", "Fact_Enrollment",
        ["UserKey", "CourseKey"], insert_cols, rows(),
    )


def load_lookups(s_conn):
    cur = s_conn.cursor()
    cur.execute("SELECT SourceUserID, UserKey FROM Dim_User")
    user_map = dict(cur.fetchall())
    cur.execute("SELECT SourceCourseID, CourseKey FROM Dim_Course")
    course_map = dict(cur.fetchall())
    cur.execute("SELECT SourceAssignID, AssignKey FROM Dim_Assign")
    assign_map = dict(cur.fetchall())
    cur.execute("SELECT SourceQuizID, QuizKey FROM Dim_Quiz")
    quiz_map = dict(cur.fetchall())
    return user_map, course_map, assign_map, quiz_map


def load_course_scales(m_conn):
    items = fetch_mariadb(m_conn, "SELECT id, grademax, calculation FROM grade_items WHERE itemtype = 'course'")
    refs = set()
    for it in items:
        if it["calculation"]:
            refs.update(int(x) for x in re.findall(r"##gi(\d+)##", it["calculation"]))

    maxmap = {}
    ref_ids = list(refs)
    for i in range(0, len(ref_ids), 500):
        chunk = ref_ids[i:i + 500]
        placeholders = ",".join(["%s"] * len(chunk))
        for r in fetch_mariadb(m_conn, f"SELECT id, grademax FROM grade_items WHERE id IN ({placeholders})", chunk):
            maxmap[r["id"]] = float(r["grademax"] or 0)

    scales = {}
    for it in items:
        fallback = float(it["grademax"] or 0)
        calc = it["calculation"]
        if not calc:
            scales[it["id"]] = fallback
            continue
        expr = calc.lstrip("=").strip()
        expr = re.sub(r"##gi(\d+)##", lambda m: repr(float(maxmap.get(int(m.group(1)), 0.0))), expr)
        expr = re.sub(r"\baverage\s*\(", "avg(", expr)
        if not re.fullmatch(r"[0-9.,()+\-*/\s]+|avg\([^()]*\)", expr):
            scales[it["id"]] = fallback
            continue
        try:
            scales[it["id"]] = float(eval(expr, {"__builtins__": {}}, {"avg": lambda *a: sum(a) / len(a)}))
        except Exception:
            scales[it["id"]] = fallback
    return scales


def sync_fact_course_grades(m_conn, s_conn, user_map, course_map):
    scales = load_course_scales(m_conn)
    sql_extract = """
        SELECT ItemID, SourceUserID, SourceCourseID, RawGrade, ItemMaxGrade, TimeModified
        FROM (
            SELECT gg.itemid AS ItemID, gg.userid AS SourceUserID, gi.courseid AS SourceCourseID,
                   gg.finalgrade AS RawGrade, gi.grademax AS ItemMaxGrade, gg.timemodified AS TimeModified,
                   ROW_NUMBER() OVER (PARTITION BY gg.userid, gi.courseid ORDER BY gg.timemodified DESC, gg.id DESC) AS rn
            FROM grade_grades gg
            JOIN grade_items gi ON gg.itemid = gi.id
            WHERE gi.itemtype = 'course'
        ) t
        WHERE rn = 1;
    """

    def rows():
        for r in stream_mariadb(m_conn, sql_extract):
            user_key = user_map.get(r["SourceUserID"])
            course_key = course_map.get(r["SourceCourseID"])
            if not user_key or not course_key:
                continue
            max_grade = scales.get(r["ItemID"], float(r["ItemMaxGrade"] or 0))
            raw_grade, max_grade, grade_10, letter, classification, is_passed = grade_to_scale10(
                r["RawGrade"], max_grade
            )
            yield (
                user_key, course_key, ts_to_datekey(r["TimeModified"]),
                raw_grade, max_grade, grade_10, letter, classification, is_passed, RUN_STARTED,
            )

    insert_cols = [
        "UserKey", "CourseKey", "DateKey", "RawGrade", "MaxGrade",
        "GradeScaled10", "LetterGrade", "GradeClassification", "IsPassed", "LastUpdated",
    ]
    return sync_via_staging(
        s_conn, "stag_Fact_Course_Grades", "Fact_Course_Grades",
        ["UserKey", "CourseKey"], insert_cols, rows(), delete_stale=True,
    )


def sync_fact_quiz_grades(m_conn, s_conn, user_map, quiz_map, course_map):
    sql_extract = """
        SELECT ItemID, SourceUserID, SourceCourseID, SourceQuizID, RawGrade, ItemMaxGrade, TimeModified
        FROM (
            SELECT gg.itemid AS ItemID, gg.userid AS SourceUserID, gi.courseid AS SourceCourseID,
                   gi.iteminstance AS SourceQuizID, gg.finalgrade AS RawGrade,
                   gi.grademax AS ItemMaxGrade, gg.timemodified AS TimeModified,
                   ROW_NUMBER() OVER (PARTITION BY gg.userid, gi.id ORDER BY gg.timemodified DESC, gg.id DESC) AS rn
            FROM grade_grades gg
            JOIN grade_items gi ON gg.itemid = gi.id
            WHERE gi.itemtype = 'mod' AND gi.itemmodule = 'quiz'
        ) t
        WHERE rn = 1;
    """

    def rows():
        for r in stream_mariadb(m_conn, sql_extract):
            user_key = user_map.get(r["SourceUserID"])
            quiz_key = quiz_map.get(r["SourceQuizID"])
            course_key = course_map.get(r["SourceCourseID"])
            if not user_key or not quiz_key or not course_key:
                continue
            raw_grade, max_grade, grade_10, letter, classification, is_passed = grade_to_scale10(
                r["RawGrade"], r["ItemMaxGrade"]
            )
            yield (
                user_key, quiz_key, course_key, ts_to_datekey(r["TimeModified"]),
                r["ItemID"], raw_grade, max_grade,
                grade_10, letter, classification, is_passed, RUN_STARTED,
            )

    insert_cols = [
        "UserKey", "QuizKey", "CourseKey", "DateKey", "SourceGradeItemID",
        "RawGrade", "MaxGrade", "GradeScaled10", "LetterGrade",
        "GradeClassification", "IsPassed", "LastUpdated",
    ]
    return sync_via_staging(
        s_conn, "stag_Fact_Quiz_Grades", "Fact_Quiz_Grades",
        ["UserKey", "QuizKey"], insert_cols, rows(), delete_stale=True,
    )


def sync_fact_assign_submissions(m_conn, s_conn, user_map, assign_map, course_map):
    sql_extract = """
        SELECT SourceSubmissionID, SourceUserID, SourceAssignID, SourceCourseID, Status,
               AttemptNumber, SubmissionTime, DueDate, MaxGrade, Grade
        FROM (
            SELECT s.id AS SourceSubmissionID, s.userid AS SourceUserID, s.assignment AS SourceAssignID,
                   a.course AS SourceCourseID, s.status AS Status, s.attemptnumber AS AttemptNumber,
                   s.timemodified AS SubmissionTime, a.duedate AS DueDate, a.grade AS MaxGrade,
                   g.grade AS Grade,
                   ROW_NUMBER() OVER (PARTITION BY s.assignment, s.userid ORDER BY s.attemptnumber DESC, s.timemodified DESC, s.id DESC) AS rn
            FROM assign_submission s
            JOIN assign a ON s.assignment = a.id
            LEFT JOIN (
                SELECT assignment, userid, attemptnumber, grade
                FROM (
                    SELECT assignment, userid, attemptnumber, grade,
                           ROW_NUMBER() OVER (PARTITION BY assignment, userid, attemptnumber ORDER BY timemodified DESC, id DESC) AS grn
                    FROM assign_grades
                ) ag
                WHERE grn = 1
            ) g ON g.assignment = s.assignment AND g.userid = s.userid AND g.attemptnumber = s.attemptnumber
        ) t
        WHERE rn = 1;
    """

    def rows():
        for r in stream_mariadb(m_conn, sql_extract):
            user_key = user_map.get(r["SourceUserID"])
            assign_key = assign_map.get(r["SourceAssignID"])
            course_key = course_map.get(r["SourceCourseID"])
            if not user_key or not assign_key or not course_key:
                continue

            status = r["Status"] or "missing"
            is_late = 1 if (
                status == "submitted"
                and r["DueDate"] and r["DueDate"] > 0
                and r["SubmissionTime"] and r["SubmissionTime"] > r["DueDate"]
            ) else 0
            days_late = (r["SubmissionTime"] - r["DueDate"]) // 86400 + 1 if is_late else 0

            raw_grade, _, scaled_10, _, _, is_passed = grade_to_scale10(
                r["Grade"], r["MaxGrade"]
            )
            yield (
                r["SourceSubmissionID"], user_key, assign_key, course_key,
                ts_to_datekey(r["SubmissionTime"]), status, is_late, days_late,
                raw_grade, scaled_10, is_passed,
                ts_to_dt(r["SubmissionTime"]), ts_to_dt(r["DueDate"]),
                int(r["AttemptNumber"] or 0), RUN_STARTED,
            )

    insert_cols = [
        "SourceSubmissionID", "UserKey", "AssignKey", "CourseKey", "DateKey",
        "SubmissionStatus", "IsLate", "DaysLate", "Grade", "GradeScaled10",
        "IsPassed", "SubmissionTime", "DueDate", "AttemptNumber", "LastUpdated",
    ]
    return sync_via_staging(
        s_conn, "stag_Fact_Assign_Submissions", "Fact_Assign_Submissions",
        ["UserKey", "AssignKey"], insert_cols, rows(), delete_stale=True,
    )


def sync_fact_course_announcements(m_conn, s_conn, user_map, course_map):
    sql_extract = """
        SELECT d.id AS SourceDiscussionID, d.forum AS SourceForumID,
               f.course AS SourceCourseID, d.userid AS SourceAuthorID,
               f.type AS ForumType, d.name AS Title, p.message AS Content,
               d.pinned AS Pinned,
               (SELECT COUNT(*) - 1 FROM forum_posts rp WHERE rp.discussion = d.id) AS ReplyCount,
               p.created AS CreatedTs, d.timemodified AS ModifiedTs
        FROM forum_discussions d
        JOIN forum f ON f.id = d.forum
        JOIN forum_posts p ON p.id = d.firstpost
        WHERE f.type IN ('news', 'general');
    """

    def rows():
        for r in stream_mariadb(m_conn, sql_extract):
            yield (
                r["SourceDiscussionID"], r["SourceForumID"],
                course_map.get(r["SourceCourseID"]), user_map.get(r["SourceAuthorID"]),
                ts_to_datekey(r["CreatedTs"]), r["ForumType"], r["Title"], r["Content"],
                int(r["Pinned"] or 0), int(r["ReplyCount"] or 0),
                ts_to_dt(r["CreatedTs"]), ts_to_dt(r["ModifiedTs"]), RUN_STARTED,
            )

    insert_cols = [
        "SourceDiscussionID", "SourceForumID", "CourseKey", "AuthorUserKey",
        "DateKey", "ForumType", "Title", "Content", "Pinned", "ReplyCount",
        "CreatedAt", "ModifiedAt", "LastUpdated",
    ]
    return sync_via_staging(
        s_conn, "stag_Fact_Course_Announcement", "Fact_Course_Announcement",
        ["SourceDiscussionID"], insert_cols, rows(), delete_stale=False,
    )


def _worker_run(task):
    name, fn_name, fn_args, run_started = task
    global RUN_STARTED
    RUN_STARTED = run_started
    try:
        m_conn = get_mariadb_conn()
        s_conn = get_mssql_conn()
    except Exception as e:
        return (name, 0, 0.0, repr(e))
    try:
        fn = globals()[fn_name]
        t0 = time.perf_counter()
        count = fn(m_conn, s_conn, *fn_args)
        return (name, count, time.perf_counter() - t0, None)
    except Exception as e:
        return (name, 0, time.perf_counter() - t0, repr(e))
    finally:
        m_conn.close()
        s_conn.close()


def run_phase(executor, label, tasks, run_started):
    order = [name for name, _, _ in tasks]
    names = ", ".join(order)
    print(f"{label} (song song): {names}", flush=True)
    results = {}
    futs = {
        executor.submit(_worker_run, (name, fn_name, args, run_started)): name
        for name, fn_name, args in tasks
    }
    for fut in as_completed(futs):
        name, count, dt, err = fut.result()
        results[name] = (count, dt, err)
    for name in order:
        count, dt, err = results[name]
        if err is not None:
            raise RuntimeError(f"{name} lá»—i: {err}")
        print(f"{name}: {count} dÃ²ng ({fmt_duration(dt)})", flush=True)


def run_etl():
    global RUN_STARTED
    t0 = time.perf_counter()
    print("Báº¯t Ä‘áº§u ETL", flush=True)

    m_conn = get_mariadb_conn()
    s_conn = get_mssql_conn()
    RUN_STARTED = s_conn.cursor().execute("SELECT SYSDATETIME()").fetchone()[0]

    try:
        with ProcessPoolExecutor(max_workers=4) as ex:
            run_phase(ex, "Cá»¥m 1", [
                ("Dim_User", "sync_dim_users", ()),
                ("Dim_Course", "sync_dim_courses", ()),
                ("Dim_Quiz", "sync_dim_quizzes", ()),
                ("Dim_Assign", "sync_dim_assigns", ()),
            ], RUN_STARTED)

            user_map, course_map, assign_map, quiz_map = load_lookups(s_conn)

            run_phase(ex, "Cá»¥m 2", [
                ("Fact_Enrollment", "sync_fact_enrollments", (user_map, course_map)),
                ("Fact_Course_Grades", "sync_fact_course_grades", (user_map, course_map)),
                ("Fact_Quiz_Grades", "sync_fact_quiz_grades", (user_map, quiz_map, course_map)),
                ("Fact_Assign_Submissions", "sync_fact_assign_submissions", (user_map, assign_map, course_map)),
                ("Fact_Course_Announcement", "sync_fact_course_announcements", (user_map, course_map)),
            ], RUN_STARTED)
        print(f"HoÃ n táº¥t ETL ({fmt_duration(time.perf_counter() - t0)})")
    except Exception as e:
        print(f"Lá»—i ETL: {e}")
        raise SystemExit(1)
    finally:
        m_conn.close()
        s_conn.close()


if __name__ == "__main__":
    run_etl()
