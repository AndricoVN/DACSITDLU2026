const RING_CIRCUMFERENCE = 119.4;

const state = {
    deadlines: [],
    courses: [],
    quizGrades: [],
    announcements: [],
    deadlinesFetchedAt: null,
    activeTab: 'assignments',
    assign: { status: 'pending', search: '', course: 'all', sort: 'due_asc' },
    quizGrade: { status: 'all', search: '', course: 'all', sort: 'score_desc' },
    transcriptSort: { key: null, dir: 'asc' },
    scoreYearFilter: 'all'
};

let scoreDistChartInstance = null;

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function fmtDate(dateStr) {
    if (!dateStr) return 'Không có hạn nộp';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'Không có hạn nộp';
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

function liveMins(item) {
    if (item.MinutesRemaining == null) return null;
    const elapsed = state.deadlinesFetchedAt ? (Date.now() - state.deadlinesFetchedAt) / 60000 : 0;
    return item.MinutesRemaining - elapsed;
}

function formatRemaining(mins) {
    if (mins === null) return { text: 'Không có hạn nộp', tone: 'success' };
    if (mins < 0) return { text: 'Quá hạn', tone: 'danger' };
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = Math.floor(mins % 60);
    const text = d > 0 ? `Còn ${d} ngày ${h} giờ` : h > 0 ? `Còn ${h} giờ ${m} phút` : `Còn ${m} phút`;
    const tone = mins <= 1440 ? 'danger' : mins <= 2880 ? 'warning' : 'success';
    return { text, tone };
}

function deadlinePct(mins) {
    if (mins === null) return 0;
    if (mins < 0) return 100;
    return Math.min(100, Math.max(3, 100 - (mins / (7 * 1440)) * 100));
}

function setRing(svgId, pct) {
    const fg = $(svgId)?.querySelector('.ring-fg');
    if (!fg) return;
    const clamped = Math.max(0, Math.min(100, pct || 0));
    fg.setAttribute('stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - clamped / 100)).toFixed(1));
}

function showToast(message, type = 'info') {
    const wrap = $('toastContainer');
    if (!wrap) return;
    const icons = {
        success: 'fa-circle-check',
        error: 'fa-circle-xmark',
        warning: 'fa-triangle-exclamation',
        info: 'fa-circle-info'
    };
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i><div>${message}</div>`;
    wrap.appendChild(el);
    setTimeout(() => {
        el.classList.add('out');
        setTimeout(() => el.remove(), 380);
    }, 3500);
}

function checkAuthState() {
    const loggedIn = Boolean(ApiService.getToken());
    $('loginView').classList.toggle('hidden', loggedIn);
    $('dashboardView').classList.toggle('hidden', !loggedIn);
    if (loggedIn) {
        initStudentProfile();
        renderSkeletonAll();
        loadStudentData(true);
    }
}

async function handleLogin() {
    const username = $('txtUsername').value.trim();
    const password = $('txtPassword').value.trim();
    const errorBox = $('loginError');
    const btnLogin = $('btnLogin');

    errorBox.classList.add('hidden');
    btnLogin.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang xác thực...';
    btnLogin.disabled = true;

    try {
        const res = await ApiService.login(username, password);
        if (res.success) {
            ApiService.setToken(res.token);
            localStorage.setItem('dlu_student_user', JSON.stringify(res.user));
            checkAuthState();
            return;
        }
        errorBox.textContent = res.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại.';
        errorBox.classList.remove('hidden');
        const card = document.querySelector('.login-card');
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
    } catch {
        errorBox.textContent = 'Không thể kết nối tới server. Vui lòng thử lại sau.';
        errorBox.classList.remove('hidden');
    } finally {
        btnLogin.innerHTML = '<span>Đăng nhập</span>';
        btnLogin.disabled = false;
    }
}

function initStudentProfile() {
    const userJson = localStorage.getItem('dlu_student_user');
    if (!userJson) return;
    const u = JSON.parse(userJson);
    $('txtFullName').textContent = u.fullName;
    $('txtIdNumber').textContent = u.idNumber || '--';
    $('txtInstitution').textContent = u.institution || 'Trường Đại học Đà Lạt';
    const initials = u.fullName.split(' ').map(n => n[0]).slice(-2).join('').toUpperCase();
    $('userAvatar').textContent = initials || 'SV';
}

function renderSkeletonAll() {
    const tables = [
        ['deadlinesTableBody', 6, 6],
        ['coursesTableBody', 6, 4],
        ['quizGradesTableBody', 6, 4]
    ];
    tables.forEach(([id, cols, rows]) => {
        const tbody = $(id);
        if (!tbody) return;
        const cells = Array.from({ length: cols }, (_, c) =>
            `<td><div class="skeleton ${c % 2 === 0 ? 'w-80' : 'w-60'}"></div></td>`
        ).join('');
        tbody.innerHTML = `<tr>${cells}</tr>`.repeat(rows);
    });
    const tl = $('timelineStrip');
    if (tl) tl.innerHTML = '';
}

function emptyStateHTML(title, desc) {
    return `<tr><td colspan="99"><div class="empty-state"><h4>${title}</h4><p>${desc}</p></div></td></tr>`;
}

async function safeFetch(label, apiCall, onSuccess) {
    try {
        const res = await apiCall();
        if (!res.success) return false;
        onSuccess(res.data);
        return true;
    } catch (e) {
        console.error(`Lỗi ${label}:`, e);
        return false;
    }
}

async function loadStudentData(silent = false) {
    const btn = $('btnRefresh');
    if (btn) btn.classList.add('loading');
    try {
        const results = await Promise.all([
            safeFetch('summary', () => ApiService.getSummary(), renderSummary),
            safeFetch('deadlines', () => ApiService.getDeadlines(), (data) => {
                state.deadlines = data || [];
                state.deadlinesFetchedAt = Date.now();
                populateCourseSelect($('assignCourse'), state.deadlines.map(i => i.CourseName), state.assign.course);
                renderTimeline();
                renderAssignments();
            }),
            safeFetch('courses', () => ApiService.getCourses(), (data) => renderCourses(data || [])),
            safeFetch('quiz-grades', () => ApiService.getQuizGrades(), (data) => {
                state.quizGrades = data || [];
                populateCourseSelect($('quizGradeCourse'), state.quizGrades.map(q => q.CourseName), state.quizGrade.course);
                renderQuizGrades();
            }),
            safeFetch('announcements', () => ApiService.getAnnouncements(), (data) => {
                state.announcements = data || [];
                renderAnnouncements();
            })
        ]);
        const fails = results.filter(r => !r).length;
        if (fails === results.length) showToast('Không thể kết nối máy chủ. Kiểm tra backend & SQL Server.', 'error');
        else if (fails > 0) showToast('Một số dữ liệu không tải được (xem Console log).', 'warning');
        else if (!silent) showToast('Đã làm mới dữ liệu từ Data Warehouse.', 'success');
    } catch (e) {
        console.error('Lỗi loadStudentData:', e);
        showToast('Có lỗi khi tải dữ liệu.', 'error');
    } finally {
        if (btn) btn.classList.remove('loading');
    }
}

function renderSummary(d) {
    const g10 = d.gpa10 == null ? null : Number(d.gpa10);
    $('valGpa10').textContent = g10 === null ? '--' : g10.toFixed(2);
    $('valUrgentDeadlines').textContent = d.urgentDeadlines;
    $('badgeUrgent').classList.toggle('hidden', !(d.urgentDeadlines > 0));

    const onTimeRate = d.onTimeRate == null ? null : Number(d.onTimeRate);
    $('valOnTimeRate').textContent = onTimeRate === null ? '--' : `${onTimeRate}%`;
    setRing('ringOnTime', onTimeRate ?? 0);
}

function populateCourseSelect(select, names, current) {
    const unique = [...new Set(names)].sort((a, b) => a.localeCompare(b, 'vi'));
    select.innerHTML = '<option value="all">Tất cả môn học</option>' +
        unique.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    select.value = unique.includes(current) ? current : 'all';
}

function renderTimeline() {
    const known = state.deadlines.filter(i => i.IsVisible != null);
    const pending = known.filter(i => i.SubmissionStatus !== 'submitted');
    const countInRange = (fn) => pending.filter(i => {
        const v = liveMins(i);
        return v !== null && fn(v);
    }).length;

    const chips = [
        ['Quá hạn', countInRange(v => v < 0), 'tl-danger'],
        ['Trong 24h', countInRange(v => v >= 0 && v <= 1440), 'tl-warning'],
        ['24–48h', countInRange(v => v > 1440 && v <= 2880), 'tl-warning'],
        ['Tuần này', countInRange(v => v > 2880 && v <= 10080), 'tl-info'],
        ['Sau 7 ngày', countInRange(v => v > 10080), 'tl-muted'],
        ['Đã nộp', known.length - pending.length, 'tl-success']
    ];
    $('timelineStrip').innerHTML = chips.map(([label, n, cls]) =>
        `<span class="tl-chip ${cls} ${n === 0 ? 'is-zero' : ''}">${label}: <strong>${n}</strong></span>`
    ).join('');
}

function scoreCellHTML(score) {
    const val = Number(score);
    return `<span class="score-strong ${val >= 4.0 ? 'score-pass' : 'score-fail'}">${val.toFixed(2)}đ</span>`;
}

function letterBadgeHTML(letter) {
    if (!letter) return '<span class="text-muted-sm">--</span>';
    const cls = letter === 'F' ? 'badge-danger' : letter === 'D' ? 'badge-warning' : 'badge-success';
    return `<span class="badge ${cls}">${escapeHtml(letter)}</span>`;
}

function handleTableEmpty(tbody, total, filteredLen, countId, emptyAll, emptyFiltered) {
    const countEl = $(countId);
    if (total === 0) {
        tbody.innerHTML = emptyStateHTML(...emptyAll);
        if (countEl) countEl.textContent = '';
        return true;
    }
    if (filteredLen === 0) {
        tbody.innerHTML = emptyStateHTML(...emptyFiltered);
        if (countEl) countEl.textContent = `0 / ${total}`;
        return true;
    }
    if (countEl) countEl.textContent = `Hiển thị ${filteredLen} / ${total}`;
    return false;
}

function quizGradeCategory(q) {
    const s = q.GradeStatus || 'insufficient';
    return s === 'no_value' ? 'not_graded' : s;
}

function renderQuizGrades() {
    const tbody = $('quizGradesTableBody');
    if (!tbody) return;

    const f = state.quizGrade;
    const search = f.search.trim().toLowerCase();
    const list = state.quizGrades
        .filter(q => {
            if (f.status !== 'all' && quizGradeCategory(q) !== f.status) return false;
            if (f.course !== 'all' && q.CourseName !== f.course) return false;
            if (search && !(q.QuizName.toLowerCase().includes(search) || q.CourseName.toLowerCase().includes(search))) return false;
            return true;
        })
        .sort((a, b) => {
            if (f.sort === 'course') return a.CourseName.localeCompare(b.CourseName, 'vi') || a.QuizName.localeCompare(b.QuizName, 'vi');
            if (f.sort === 'name') return a.QuizName.localeCompare(b.QuizName, 'vi');
            return (b.GradeScaled10 ?? -1) - (a.GradeScaled10 ?? -1);
        });


    if (handleTableEmpty(
        tbody, state.quizGrades.length, list.length, 'quizGradeResultCount',
        ['Không có bài kiểm tra', 'Chưa có quiz nào trong các môn bạn đang học.'],
        ['Không có kết quả phù hợp', 'Thử chọn "Tất cả" hoặc xóa từ khóa tìm kiếm.']
    )) return;

    tbody.innerHTML = list.map(q => {
        const status = quizGradeCategory(q);
        const scoreCell = status === 'graded' && q.GradeScaled10 != null
            ? scoreCellHTML(q.GradeScaled10)
            : `<span class="text-muted-sm">${status === 'insufficient' ? 'Chưa đủ dữ liệu' : 'Chưa có điểm'}</span>`;

        const badge = status === 'graded'
            ? '<span class="badge badge-success">Đã có điểm</span>'
            : status === 'insufficient'
                ? '<span class="badge badge-warning">Chưa đủ dữ liệu</span>'
                : '<span class="badge badge-info">Chưa chấm</span>';

        return `<tr>
            <td><div class="assign-name">${escapeHtml(q.QuizName)}</div></td>
            <td><span class="course-name">${escapeHtml(q.CourseName)}</span></td>
            <td>${scoreCell}</td>
            <td>${letterBadgeHTML(q.LetterGrade)}</td>
            <td>${badge}</td>
        </tr>`;
    }).join('');
}

function renderAnnouncements() {
    const tbody = $('announcementsTableBody');
    if (!tbody) return;
    if (state.announcements.length === 0) {
        tbody.innerHTML = emptyStateHTML('Chưa có thông báo', 'Các môn bạn đang học chưa có thông báo nào.');
        return;
    }
    tbody.innerHTML = state.announcements.map((a, i) => `<tr class="announcement-row" data-index="${i}" style="cursor:pointer">
        <td><div class="assign-name">${a.Pinned ? '<i class="fa-solid fa-thumbtack"></i> ' : ''}${escapeHtml(a.Title)}</div></td>
        <td><span class="course-name">${escapeHtml(a.CourseName)}</span></td>
        <td>${escapeHtml(a.AuthorName || '--')}</td>
        <td>${fmtDate(a.CreatedAt)}</td>
        <td>${a.ReplyCount ?? 0}</td>
    </tr>`).join('');
    tbody.querySelectorAll('.announcement-row').forEach(row => {
        row.addEventListener('click', () => {
            const a = state.announcements[Number(row.dataset.index)];
            $('announcementDetail').innerHTML = `<div class="glass-card" style="margin-top:16px;padding:20px">
                <h3>${escapeHtml(a.Title)}</h3>
                <p class="section-desc">${escapeHtml(a.CourseName)} · ${escapeHtml(a.AuthorName || '--')} · ${fmtDate(a.CreatedAt)}</p>
                <div>${a.Content || ''}</div>
            </div>`;
        });
    });
}

function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('#actionCenter .tab').forEach(t => {
        const active = t.dataset.tab === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
    });
    $('panel-assignments').classList.toggle('active', tab === 'assignments');
    $('panel-quiz-grades').classList.toggle('active', tab === 'quiz-grades');
    $('panel-announcements').classList.toggle('active', tab === 'announcements');
}

function bindPills(rowId, filterKey) {
    const row = $(rowId);
    if (!row) return;
    row.querySelectorAll('.pill').forEach(p => {
        p.addEventListener('click', () => {
            row.querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
            p.classList.add('active');
            state[filterKey].status = p.dataset.status;
            if (filterKey === 'assign') renderAssignments();
            else if (filterKey === 'quizGrade') renderQuizGrades();
        });
    });
}

function assignCategory(item) {
    if (item.SubmissionStatus === 'submitted') return 'submitted';
    if (item.IsVisible == null) return 'unknown';
    if (item.NotOpen) return 'notopen';
    const mins = liveMins(item);
    if (mins !== null && mins < 0) return 'overdue';
    if (mins !== null && mins <= 48 * 60) return 'urgent';
    return 'pending';
}

function assignmentRemainCell(cat, item, mins) {
    if (cat === 'unknown') return '<span class="text-muted-sm">Không xác định</span>';
    if (cat === 'notopen') return '<span class="text-muted-sm">Chưa mở nộp</span>';
    if (item.DueDate == null) return '<span class="text-muted-sm">Không có hạn nộp</span>';
    if (cat === 'overdue') return '<span class="countdown-text tone-danger">Quá hạn</span>';
    const r = formatRemaining(mins);
    return `<div class="countdown-wrap"><span class="countdown-text tone-${r.tone}">${r.text}</span><div class="mini-progress"><span class="tone-${r.tone}" style="width:${deadlinePct(mins)}%"></span></div></div>`;
}

function assignmentBadge(cat, item) {
    if (cat === 'submitted') return item.IsLate ? '<span class="badge badge-warning">Đã nộp (Trễ)</span>' : '<span class="badge badge-success">Đã nộp đúng hạn</span>';
    if (cat === 'unknown') return '<span class="badge badge-warning">Thiếu dữ liệu bài tập</span>';
    if (cat === 'notopen') return '<span class="badge badge-info">Chưa mở nộp</span>';
    if (cat === 'urgent') return '<span class="badge badge-danger">Sắp hết hạn</span>';
    return item.SubmissionStatus === 'draft' ? '<span class="badge badge-warning">Bản nháp</span>' : '<span class="badge badge-info">Chưa nộp</span>';
}

function assignmentGradeCell(item) {
    if (item.GradeScaled10 != null) return scoreCellHTML(item.GradeScaled10);
    if (item.IsGroupAssign) return '<span class="text-muted-sm">Không có kết quả</span>';
    if (item.SubmissionStatus === 'submitted') return '<span class="text-muted-sm">Chưa có điểm</span>';
    return '<span class="text-muted-sm">--</span>';
}

function renderAssignments() {
    const tbody = $('deadlinesTableBody');
    if (!tbody) return;

    const f = state.assign;
    const search = f.search.trim().toLowerCase();
    const grp = (i) => (assignCategory(i) === 'submitted' ? 1 : 0);
    const sortMins = (i) => liveMins(i) ?? Number.MAX_SAFE_INTEGER;

    const list = state.deadlines
        .filter(item => {
            const cat = assignCategory(item);
            const mins = liveMins(item);
            if (f.status === 'pending' && (cat === 'submitted' || cat === 'overdue' || cat === 'unknown' || mins === null)) return false;
            if (f.status === 'overdue' && cat !== 'overdue') return false;
            if (f.status === 'submitted' && cat !== 'submitted') return false;
            if (f.course !== 'all' && item.CourseName !== f.course) return false;
            if (search && !(item.AssignName.toLowerCase().includes(search) || item.CourseName.toLowerCase().includes(search))) return false;
            return true;
        })
        .sort((a, b) => {
            if (f.sort === 'due_desc') return grp(a) - grp(b) || sortMins(b) - sortMins(a);
            if (f.sort === 'course') return a.CourseName.localeCompare(b.CourseName, 'vi') || sortMins(a) - sortMins(b);
            return grp(a) - grp(b) || sortMins(a) - sortMins(b);
        });

    const need = state.deadlines.filter(i => {
        const cat = assignCategory(i);
        return cat !== 'submitted' && cat !== 'unknown';
    }).length;
    const thRemaining = $('thRemaining');
    if (thRemaining) thRemaining.style.display = f.status === 'submitted' ? 'none' : '';

    if (handleTableEmpty(
        tbody, state.deadlines.length, list.length, 'assignResultCount',
        ['Không có bài tập nào', 'Tuyệt vời! Bạn không còn bài tập nào trong các môn đang học.'],
        ['Không có kết quả phù hợp', 'Thử đổi bộ lọc, chọn "Tất cả" hoặc xóa từ khóa tìm kiếm.']
    )) return;

    tbody.innerHTML = list.map(item => {
        const cat = assignCategory(item);
        const mins = liveMins(item);
        const draftHint = item.SubmissionStatus === 'draft' ? '<span class="draft-hint"><i class="fa-solid fa-pen"></i> Bản nháp</span>' : '';
        return `<tr>
            <td><div class="assign-name">${escapeHtml(item.AssignName)}</div>${draftHint}</td>
            <td><span class="course-name">${escapeHtml(item.CourseName)}</span></td>
            <td><span class="text-muted-sm">${fmtDate(item.DueDate)}</span></td>
            ${f.status === 'submitted' ? '' : `<td>${assignmentRemainCell(cat, item, mins)}</td>`}
            <td>${assignmentBadge(cat, item)}</td>
            <td>${assignmentGradeCell(item)}</td>
        </tr>`;
    }).join('');
}

const courseAvg = (c) => (c.AssignAverage == null ? null : Number(c.AssignAverage));

function letterFor(score) {
    if (score === null) return null;
    if (score >= 8.5) return 'A';
    if (score >= 7.0) return 'B';
    if (score >= 5.5) return 'C';
    if (score >= 4.0) return 'D';
    return 'F';
}

function passesYearFilter(c) {
    const f = state.scoreYearFilter;
    if (f === 'all') return true;
    const y = c.Year == null ? null : Number(c.Year);
    if (y === null) return false;
    const currentYear = new Date().getFullYear();
    if (f === 'current') return y === currentYear;
    if (f === 'previous') return y === currentYear - 1;
    const target = parseInt(f, 10);
    return !isNaN(target) && y === target;
}

function progressCell(c) {
    if (!c.TotalAssigns) return '<span class="text-muted-sm">--</span>';
    const sub = c.SubmittedAssigns || 0;
    const pct = Math.round((100 * sub) / c.TotalAssigns);
    return `<div class="progress-cell"><div class="mini-progress"><span class="p-cyan" style="width:${pct}%"></span></div><span class="progress-label">BT ${sub}/${c.TotalAssigns}</span></div>`;
}

function renderCourses(data) {
    state.courses = data;
    const tbody = $('coursesTableBody');
    if (!tbody) return;

    if (!data.length) {
        tbody.innerHTML = emptyStateHTML('Chưa có dữ liệu bảng điểm', 'Dữ liệu sẽ xuất hiện sau khi ETL đồng bộ từ Moodle.');
        renderScoreDistributionChart();
        return;
    }

    const list = data.filter(passesYearFilter);
    if (!list.length) {
        tbody.innerHTML = emptyStateHTML('Không có môn học', 'Không có học phần trong phạm vi năm đã chọn.');
        renderScoreDistributionChart();
        return;
    }

    const { key, dir } = state.transcriptSort;
    if (key) {
        const mul = dir === 'asc' ? 1 : -1;
        list.sort((a, b) => {
            if (key === 'name') return (a.CourseName || '').localeCompare(b.CourseName || '', 'vi') * mul;
            return ((courseAvg(a) ?? -1) - (courseAvg(b) ?? -1)) * mul;
        });
    }

    tbody.innerHTML = list.map(c => {
        const dtb = courseAvg(c);
        const dtbText = dtb !== null ? dtb.toFixed(2) : 'Chưa có điểm';
        const dtbClass = dtb !== null ? (dtb >= 4.0 ? 'grade-pass' : 'grade-fail') : 'text-muted-sm';
        const gradeTitle = c.RawGrade != null && c.MaxGrade
            ? ` title="Điểm tổng kết môn trong Moodle: ${Number(c.RawGrade).toFixed(2)} / ${Number(c.MaxGrade).toFixed(2)}"`
            : '';

        return `<tr>
            <td><div class="assign-name">${escapeHtml(c.CourseName)}</div></td>
            <td>${progressCell(c)}</td>
            <td${gradeTitle}><strong class="${dtbClass}">${dtbText}</strong></td>
            <td>${letterBadgeHTML(letterFor(dtb))}</td>
        </tr>`;
    }).join('');

    renderScoreDistributionChart();
}

function chartThemeColors() {
    const cs = getComputedStyle(document.body);
    const token = (name) => cs.getPropertyValue(name).trim();
    return {
        text: token('--text-secondary'),
        grid: token('--chart-grid'),
        tooltipBg: token('--toast-bg'),
        tooltipText: token('--text-primary'),
        danger: token('--color-danger'),
        orange: token('--color-orange'),
        amber: token('--color-amber'),
        success: token('--color-success'),
        cyan: token('--color-cyan'),
        purple: token('--color-purple')
    };
}

function updateScoreYearOptions() {
    const yearSelect = $('scoreYearSelect');
    if (!yearSelect || !state.courses.length) return;

    const currentYear = new Date().getFullYear();
    const btnCurrent = document.querySelector('#scoreYearToggle button[data-year="current"]');
    if (btnCurrent) btnCurrent.textContent = `Năm nay (${currentYear})`;
    const btnPrevious = document.querySelector('#scoreYearToggle button[data-year="previous"]');
    if (btnPrevious) btnPrevious.textContent = `Năm trước (${currentYear - 1})`;

    const existing = new Set(Array.from(yearSelect.options).map(o => o.value));
    const years = [...new Set(state.courses.map(c => Number(c.Year)).filter(n => !isNaN(n) && n > 0))].sort((a, b) => b - a);
    years.forEach(yr => {
        const val = String(yr);
        if (existing.has(val)) return;
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = `Năm ${yr}`;
        yearSelect.appendChild(opt);
    });
}

function currentYearFilterLabel() {
    const filter = state.scoreYearFilter;
    const currentYear = new Date().getFullYear();
    if (filter === 'current') return `Năm nay (${currentYear})`;
    if (filter === 'previous') return `Năm trước (${currentYear - 1})`;
    const parsed = parseInt(filter, 10);
    return filter !== 'all' && !isNaN(parsed) ? `Năm ${parsed}` : 'Tất cả các năm';
}

function renderScoreDistributionChart() {
    const canvas = $('scoreDistributionChart');
    if (!canvas) return;

    updateScoreYearOptions();

    if (scoreDistChartInstance) {
        scoreDistChartInstance.destroy();
        scoreDistChartInstance = null;
    }

    const summaryEl = $('scoreDistSummary');
    if (!state.courses.length) {
        if (summaryEl) summaryEl.innerHTML = '<span class="text-muted-sm">Chưa có dữ liệu học phần</span>';
        return;
    }

    const filteredCourses = state.courses.filter(passesYearFilter);
    const scoreLabels = Array.from({ length: 11 }, (_, i) => String(i));
    const counts = new Array(11).fill(0);
    const coursesInScore = Array.from({ length: 11 }, () => []);

    filteredCourses.forEach(c => {
        const score = courseAvg(c);
        if (score === null) return;
        const bucket = Math.min(10, Math.max(0, Math.round(score)));
        counts[bucket]++;
        coursesInScore[bucket].push({
            name: c.CourseName,
            score: score.toFixed(2),
            letter: letterFor(score) || '--'
        });
    });

    const th = chartThemeColors();
    const barColors = [
        th.danger, th.danger, th.danger, th.danger,
        th.orange, th.amber, th.amber,
        th.success, th.success, th.cyan, th.purple
    ];

    scoreDistChartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: scoreLabels.map(s => `${s} điểm`),
            datasets: [{
                label: 'Số lượng môn học',
                data: counts,
                backgroundColor: barColors,
                borderColor: barColors,
                borderWidth: 1.5,
                borderRadius: 8,
                maxBarThickness: 45
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 450 },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: th.tooltipBg,
                    titleColor: th.tooltipText,
                    bodyColor: th.text,
                    padding: 12,
                    boxPadding: 6,
                    cornerRadius: 8,
                    callbacks: {
                        title: (items) => {
                            const idx = items[0].dataIndex;
                            return `Thang điểm ${scoreLabels[idx]} (${counts[idx]} môn học)`;
                        },
                        label: (item) => {
                            const list = coursesInScore[item.dataIndex];
                            return list.length ? list.map(c => `• ${c.name}: ${c.score} (${c.letter})`) : ' Không có môn học nào ở mức này.';
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: th.text, font: { size: 11, family: 'Inter', weight: 600 } }
                },
                y: {
                    min: 0,
                    max: Math.max(4, Math.max(...counts, 0) + 1),
                    ticks: { stepSize: 1, precision: 0, color: th.text, font: { size: 11, family: 'Inter' } },
                    grid: { color: th.grid },
                    title: { display: true, text: 'Số môn học', color: th.text, font: { size: 10, family: 'Inter' } }
                }
            }
        }
    });

    if (!summaryEl) return;
    const filterLabel = currentYearFilterLabel();
    if (!filteredCourses.length) {
        summaryEl.innerHTML = `<div class="score-dist-empty">Không tìm thấy môn học nào thuộc <strong>${escapeHtml(filterLabel)}</strong>.</div>`;
        return;
    }

    const validGrades = filteredCourses.map(courseAvg).filter(v => v !== null);
    const avg = validGrades.length ? (validGrades.reduce((a, b) => a + b, 0) / validGrades.length).toFixed(2) : '--';
    const passed = validGrades.filter(v => v >= 4.0).length;
    const items = [
        ['Môn có điểm', validGrades.length, 'tone-primary'],
        [`Điểm TB (${escapeHtml(filterLabel)})`, avg, 'tone-primary'],
        ['Đạt (≥ 4.0)', passed, 'tone-success'],
        ['Chưa đạt (< 4.0)', validGrades.length - passed, 'tone-danger']
    ];
    summaryEl.innerHTML = items.map(([label, val, cls]) =>
        `<div><span>${label}: <strong class="${cls}">${val}</strong></span></div>`
    ).join('');
}

function goToAssignments(pillStatus) {
    switchTab('assignments');
    $('assignPills')?.querySelector(`.pill[data-status="${pillStatus}"]`)?.click();
    $('actionCenter').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function bindFilterControls(prefix, filterKey, renderFn) {
    $(`${prefix}Search`).addEventListener('input', debounce((e) => {
        state[filterKey].search = e.target.value;
        renderFn();
    }, 200));
    $(`${prefix}Course`).addEventListener('change', (e) => {
        state[filterKey].course = e.target.value;
        renderFn();
    });
    $(`${prefix}Sort`).addEventListener('change', (e) => {
        state[filterKey].sort = e.target.value;
        renderFn();
    });
}

function setScoreYearFilter(val) {
    state.scoreYearFilter = val;
    document.querySelectorAll('#scoreYearToggle button').forEach(b => {
        b.classList.toggle('active', b.dataset.year === val);
    });
    const selectEl = $('scoreYearSelect');
    if (selectEl) selectEl.value = val;
    renderCourses(state.courses);
}

function bindEvents() {
    $('loginForm').addEventListener('submit', async (e) => { e.preventDefault(); await handleLogin(); });
    $('btnLogout').addEventListener('click', () => {
        if (confirm('Bạn có chắc chắn muốn đăng xuất?')) {
            ApiService.clearToken();
            checkAuthState();
        }
    });

    $('btnRefresh').addEventListener('click', () => loadStudentData(false));
    setInterval(() => { if (ApiService.getToken()) loadStudentData(true); }, 5 * 60 * 1000);
    setInterval(() => { if (state.deadlines.length) renderAssignments(); }, 30 * 1000);

    document.querySelectorAll('#actionCenter .tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));

    bindPills('assignPills', 'assign');
    bindPills('quizGradePills', 'quizGrade');
    bindFilterControls('assign', 'assign', renderAssignments);
    bindFilterControls('quizGrade', 'quizGrade', renderQuizGrades);

    document.querySelectorAll('#scoreYearToggle button').forEach(btn => {
        btn.addEventListener('click', () => setScoreYearFilter(btn.dataset.year));
    });
    $('scoreYearSelect')?.addEventListener('change', (e) => setScoreYearFilter(e.target.value));

    $('kpiGpa').addEventListener('click', () => $('transcriptSection').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('kpiUrgent').addEventListener('click', () => goToAssignments('pending'));
    $('kpiOnTime').addEventListener('click', () => goToAssignments('all'));

    document.querySelectorAll('.kpi-clickable').forEach(card => {
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                card.click();
            }
        });
    });

    document.querySelectorAll('#transcriptSection .th-sortable').forEach(th => {
        th.addEventListener('click', () => {
            const key = th.dataset.sort;
            state.transcriptSort = state.transcriptSort.key === key
                ? { key, dir: state.transcriptSort.dir === 'asc' ? 'desc' : 'asc' }
                : { key, dir: 'asc' };
            document.querySelectorAll('#transcriptSection .th-sortable').forEach(t => t.classList.remove('asc', 'desc'));
            th.classList.add(state.transcriptSort.dir);
            renderCourses(state.courses);
        });
    });

    document.addEventListener('keydown', (e) => {
        if (e.key !== '/') return;
        const tag = document.activeElement?.tagName || '';
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
        e.preventDefault();
        const input = $('assignSearch');
        if (input) {
            input.focus();
            input.select();
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    checkAuthState();
});
