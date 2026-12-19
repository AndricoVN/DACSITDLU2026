const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const sql = require('mssql');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

const dbConfig = {
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD || '',
    server: process.env.DB_SERVER || 'sqlserver',
    port: parseInt(process.env.DB_PORT, 10) || 1433,
    database: process.env.DB_NAME || 'lms_datawarehouse_v2',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        enableArithAbort: true
    },
    pool: { max: 15, min: 0, idleTimeoutMillis: 30000 }
};

const poolPromise = new sql.ConnectionPool(dbConfig)
    .connect()
    .catch(err => console.error(err.message));

function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ success: false, message: 'Vui lÃ²ng Ä‘Äƒng nháº­p Ä‘á»ƒ tiáº¿p tá»¥c.' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ success: false, message: 'PhiÃªn lÃ m viá»‡c Ä‘Ã£ háº¿t háº¡n.' });
        }
        req.user = user;
        next();
    });
}

function resolveMssv(...values) {
    for (const value of values) {
        if (!value) continue;
        const runs = String(value).match(/\d+/g) || [];
        const codes = runs.filter(run => run.length === 7);
        if (codes.length === 1) return codes[0];
    }
    return null;
}

app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Vui lÃ²ng nháº­p tÃªn Ä‘Äƒng nháº­p vÃ  máº­t kháº©u.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('username', sql.NVarChar, username.trim())
            .query(`
                SELECT UserKey, SourceUserID, Username, PasswordHash, IdNumber, FullName, Email, Department, Institution, IsSuspended, IsStudent
                FROM Dim_User 
                WHERE Username = @username;
            `);

        if (result.recordset.length === 0) {
            return res.status(401).json({ success: false, message: 'TÃ i khoáº£n khÃ´ng tá»“n táº¡i trÃªn há»‡ thá»‘ng DLU.' });
        }

        const user = result.recordset[0];

        if (!user.IsStudent) {
            return res.status(403).json({ 
                success: false, 
                message: 'Cá»•ng nÃ y chá»‰ dÃ nh riÃªng cho sinh viÃªn. Giáº£ng viÃªn/Quáº£n trá»‹ viÃªn vui lÃ²ng sá»­ dá»¥ng há»‡ thá»‘ng quáº£n trá»‹.' 
            });
        }

        if (user.IsSuspended) {
            return res.status(403).json({
                success: false,
                message: 'TÃ i khoáº£n Ä‘ang bá»‹ Ä‘Ã¬nh chá»‰. Vui lÃ²ng liÃªn há»‡ PhÃ²ng ÄÃ o táº¡o.'
            });
        }

        let isMatch = false;
        if (/^\$2[aby]\$/.test(user.PasswordHash || '')) {
            isMatch = await bcrypt
                .compare(password, user.PasswordHash.replace(/^\$2y\$/, '$2a$'))
                .catch(err => {
                    console.error('Bcrypt error:', err.message);
                    return false;
                });
        }

        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Máº­t kháº©u khÃ´ng chÃ­nh xÃ¡c.' });
        }

        const mssv = resolveMssv(user.IdNumber, user.Username, user.Email);
        if (!mssv) {
            return res.status(403).json({
                success: false,
                message: 'KhÃ´ng xÃ¡c Ä‘á»‹nh Ä‘Æ°á»£c MSSV 7 sá»‘ tá»« tÃ i khoáº£n. Vui lÃ²ng liÃªn há»‡ PhÃ²ng ÄÃ o táº¡o.'
            });
        }

        const token = jwt.sign(
            { 
                userKey: user.UserKey, 
                sourceUserId: user.SourceUserID,
                username: user.Username, 
                fullName: user.FullName 
            }, 
            JWT_SECRET, 
            { expiresIn: '7d' }
        );

        res.json({
            success: true,
            message: 'ÄÄƒng nháº­p thÃ nh cÃ´ng!',
            token,
            user: {
                userKey: user.UserKey,
                username: user.Username,
                idNumber: mssv,
                fullName: user.FullName,
                email: user.Email,
                department: user.Department || 'Khoa CÃ´ng nghá»‡ ThÃ´ng tin',
                institution: user.Institution || 'TrÆ°á»ng Äáº¡i há»c ÄÃ  Láº¡t'
            }
        });

    } catch (err) {
        res.status(500).json({ success: false, message: 'Lá»—i server: ' + err.message });
    }
});

const roundOrNull = (val, digits) => (val == null ? null : Number(Number(val).toFixed(digits)));

const studentRoute = (fn) => async (req, res) => {
    try {
        const pool = await poolPromise;
        const query = (sqlText) => pool.request().input('userKey', sql.Int, req.user.userKey).query(sqlText);
        res.json({ success: true, data: await fn(query) });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};

app.get('/api/student/summary', authenticateToken, studentRoute(async (query) => {
    const result = await query(`
        SELECT
            (SELECT COUNT(*) FROM Fact_Enrollment WHERE UserKey = @userKey AND IsActive = 1) AS EnrolledCourses,
            (SELECT AVG(fas.GradeScaled10) FROM Fact_Assign_Submissions fas
               JOIN Dim_Assign da ON da.AssignKey = fas.AssignKey
              WHERE fas.UserKey = @userKey
                AND fas.SubmissionStatus = 'submitted'
                AND fas.GradeScaled10 IS NOT NULL
                AND da.IsGroupAssign = 0) AS AvgGrade10;

        SELECT
            SUM(CASE WHEN da.DueDate >= GETDATE() AND da.DueDate <= DATEADD(hour, 48, GETDATE()) THEN 1 ELSE 0 END) AS UrgentDeadlines,
            SUM(CASE WHEN da.DueDate < GETDATE() THEN 1 ELSE 0 END) AS OverdueCount
        FROM Dim_Assign da
        JOIN Fact_Enrollment de ON (de.CourseKey = da.CourseKey AND de.UserKey = @userKey AND de.IsActive = 1)
        LEFT JOIN Fact_Assign_Submissions fas ON (da.AssignKey = fas.AssignKey AND fas.UserKey = @userKey)
        WHERE da.IsVisible = 1
          AND da.IsGroupAssign = 0
          AND (fas.SubmissionStatus IS NULL OR fas.SubmissionStatus <> 'submitted')
          AND (da.AllowFromDate IS NULL OR da.AllowFromDate <= GETDATE());

        SELECT
            SUM(CASE WHEN fas.DueDate IS NOT NULL THEN 1 ELSE 0 END) AS TotalSubmitted,
            SUM(CASE WHEN fas.DueDate IS NOT NULL AND fas.IsLate = 0 THEN 1 ELSE 0 END) AS OnTimeCount
        FROM Fact_Assign_Submissions fas
        JOIN Dim_Assign da ON da.AssignKey = fas.AssignKey
        WHERE fas.UserKey = @userKey
          AND fas.SubmissionStatus = 'submitted'
          AND da.IsGroupAssign = 0;
    `);

    const gpaData = result.recordsets[0]?.[0] || {};
    const dlData = result.recordsets[1]?.[0] || {};
    const discData = result.recordsets[2]?.[0] || {};
    const totalSub = discData.TotalSubmitted || 0;

    return {
        gpa10: roundOrNull(gpaData.AvgGrade10, 2),
        gpa4: null,
        enrolledCourses: gpaData.EnrolledCourses || 0,
        urgentDeadlines: dlData.UrgentDeadlines || 0,
        overdueCount: dlData.OverdueCount || 0,
        onTimeRate: totalSub > 0 ? roundOrNull(((discData.OnTimeCount || 0) / totalSub) * 100, 1) : null
    };
}));

app.get('/api/student/deadlines', authenticateToken, studentRoute(async (query) => {
    const result = await query(`
        SELECT
            da.AssignKey,
            da.AssignName,
            dc.CourseName,
            dc.CourseShortName,
            da.DueDate,
            da.IsGroupAssign,
            da.IsVisible,
            CASE WHEN da.AllowFromDate IS NOT NULL AND da.AllowFromDate > GETDATE() THEN 1 ELSE 0 END AS NotOpen,
            fas.SubmissionStatus,
            fas.SubmissionTime,
            fas.Grade,
            fas.GradeScaled10,
            fas.IsLate,
            CASE
                WHEN da.DueDate IS NULL THEN NULL
                WHEN da.DueDate < GETDATE() THEN -1.0
                ELSE DATEDIFF(second, GETDATE(), da.DueDate) / 60.0
            END AS MinutesRemaining
        FROM Dim_Assign da
        JOIN Dim_Course dc ON da.CourseKey = dc.CourseKey
        JOIN Fact_Enrollment de ON (de.CourseKey = da.CourseKey AND de.UserKey = @userKey AND de.IsActive = 1)
        LEFT JOIN Fact_Assign_Submissions fas ON (da.AssignKey = fas.AssignKey AND fas.UserKey = @userKey)
        WHERE da.IsVisible = 1 OR da.IsVisible IS NULL
        ORDER BY
            CASE
                WHEN fas.SubmissionStatus = 'submitted' THEN 3
                WHEN fas.SubmissionStatus = 'draft' THEN 2
                ELSE 1
            END,
            da.DueDate ASC;
    `);
    return result.recordset;
}));

app.get('/api/student/courses', authenticateToken, studentRoute(async (query) => {
    const result = await query(`
        SELECT
            dc.CourseKey,
            dc.CourseName,
            dc.CourseShortName,
            dc.CourseCode,
            fcg.GradeScaled10 AS FinalGrade10,
            fcg.LetterGrade,
            fcg.GradeClassification,
            fcg.IsPassed,
            fcg.RawGrade,
            fcg.MaxGrade,
            CASE WHEN fcg.CourseGradeKey IS NULL THEN 'missing' WHEN fcg.GradeScaled10 IS NULL THEN 'no_value' ELSE 'graded' END AS GradeStatus,
            YEAR(dc.StartDate) AS Year,
            assign_stat.AssignAverage,
            COALESCE(assign_stat.PendingAssigns, 0) AS PendingAssigns,
            COALESCE(assign_stat.TotalAssigns, 0) AS TotalAssigns,
            COALESCE(assign_stat.SubmittedAssigns, 0) AS SubmittedAssigns,
            COALESCE(assign_stat.GradedAssigns, 0) AS GradedAssigns
        FROM Fact_Enrollment de
        JOIN Dim_Course dc ON de.CourseKey = dc.CourseKey
        LEFT JOIN Fact_Course_Grades fcg ON (fcg.CourseKey = dc.CourseKey AND fcg.UserKey = @userKey)
        OUTER APPLY (
            SELECT
                AVG(CASE WHEN fas.SubmissionStatus = 'submitted' AND fas.Grade IS NOT NULL THEN fas.GradeScaled10 END) AS AssignAverage,
                SUM(CASE WHEN fas.UserKey IS NOT NULL AND (fas.SubmissionStatus <> 'submitted' OR fas.SubmissionStatus IS NULL) THEN 1 ELSE 0 END) AS PendingAssigns,
                COUNT(DISTINCT da.AssignKey) AS TotalAssigns,
                COUNT(DISTINCT CASE WHEN fas.SubmissionStatus = 'submitted' THEN da.AssignKey END) AS SubmittedAssigns,
                COUNT(DISTINCT CASE WHEN fas.GradeScaled10 IS NOT NULL THEN da.AssignKey END) AS GradedAssigns
            FROM Dim_Assign da
            LEFT JOIN Fact_Assign_Submissions fas
                ON fas.AssignKey = da.AssignKey AND fas.UserKey = @userKey
            WHERE da.CourseKey = dc.CourseKey AND da.IsVisible = 1 AND da.IsGroupAssign = 0
        ) assign_stat
        WHERE de.UserKey = @userKey
        ORDER BY fcg.GradeScaled10 ASC;
    `);
    return result.recordset;
}));

app.get('/api/student/quiz-grades', authenticateToken, studentRoute(async (query) => {
    const result = await query(`
        SELECT
            dq.QuizKey,
            dq.QuizName,
            dq.TimeOpen,
            dq.TimeClose,
            dq.TimeLimitMinutes,
            dq.HasGradeItem,
            dc.CourseKey,
            dc.CourseName,
            dc.CourseShortName,
            fqg.RawGrade,
            fqg.MaxGrade,
            fqg.GradeScaled10,
            fqg.LetterGrade,
            fqg.GradeClassification,
            fqg.IsPassed,
            CASE
                WHEN fqg.QuizGradeKey IS NULL AND dq.HasGradeItem = 0 THEN 'insufficient'
                WHEN fqg.QuizGradeKey IS NULL THEN 'not_graded'
                WHEN fqg.GradeScaled10 IS NULL THEN 'no_value'
                ELSE 'graded'
            END AS GradeStatus
        FROM Dim_Quiz dq
        JOIN Dim_Course dc ON dq.CourseKey = dc.CourseKey
        JOIN Fact_Enrollment de ON (de.CourseKey = dc.CourseKey AND de.UserKey = @userKey AND de.IsActive = 1)
        LEFT JOIN Fact_Quiz_Grades fqg ON (fqg.QuizKey = dq.QuizKey AND fqg.UserKey = @userKey)
        ORDER BY dc.CourseName ASC, dq.QuizName ASC;
    `);
    return result.recordset;
}));

const sanitizeAnnouncement = (html) => String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');

app.get('/api/student/announcements', authenticateToken, studentRoute(async (query) => {
    const result = await query(`
        SELECT TOP 100
            fca.AnnouncementKey,
            fca.SourceDiscussionID,
            fca.ForumType,
            fca.Title,
            fca.Content,
            fca.Pinned,
            fca.ReplyCount,
            fca.CreatedAt,
            fca.ModifiedAt,
            dc.CourseKey,
            dc.CourseName,
            dc.CourseShortName,
            du.FullName AS AuthorName
        FROM Fact_Course_Announcement fca
        JOIN Dim_Course dc ON dc.CourseKey = fca.CourseKey
        JOIN Fact_Enrollment de ON (de.CourseKey = dc.CourseKey AND de.UserKey = @userKey AND de.IsActive = 1)
        LEFT JOIN Dim_User du ON du.UserKey = fca.AuthorUserKey
        ORDER BY fca.Pinned DESC, fca.CreatedAt DESC;
    `);
    return result.recordset.map(row => ({ ...row, Content: sanitizeAnnouncement(row.Content) }));
}));

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

app.listen(PORT, () => {
    console.log(`http://localhost:${PORT}`);
});
