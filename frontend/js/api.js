/**
 * api.js
 * Quản lý các lệnh gọi HTTP REST API kèm JWT Authentication
 */
const API_BASE_URL = 'api';

const ApiService = {
    getToken() {
        return localStorage.getItem('dlu_student_token');
    },

    setToken(token) {
        localStorage.setItem('dlu_student_token', token);
    },

    clearToken() {
        localStorage.removeItem('dlu_student_token');
        localStorage.removeItem('dlu_student_user');
    },

    async request(endpoint, options = {}, auth = true) {
        const headers = { 'Content-Type': 'application/json', ...options.headers };
        if (auth) {
            const token = this.getToken();
            headers.Authorization = token ? `Bearer ${token}` : '';
        }
        const response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });
        return response.json();
    },

    login(username, password) {
        return this.request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        }, false);
    },

    getSummary()    { return this.request('/student/summary'); },
    getDeadlines()  { return this.request('/student/deadlines'); },
    getCourses()    { return this.request('/student/courses'); },
    getQuizGrades() { return this.request('/student/quiz-grades'); },
    getAnnouncements() { return this.request('/student/announcements'); }
};
