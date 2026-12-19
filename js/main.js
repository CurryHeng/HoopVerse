let players = [];
let filteredPlayers = [];
let selectedTeam = '全部';
let searchQuery = '';
let debounceTimer = null;

// 前后端同域部署（Flask 同时托管页面和 /api），一律走相对路径。
// 如需拆分部署，可在页面中先定义 window.API_BASE 覆盖。
const API_BASE = window.API_BASE || '';

async function apiFetch(path, options = {}) {
    const headers = { ...getAuthHeaders(), ...options.headers };
    const r = await fetch(`${API_BASE}${path}`, { ...options, headers });
    return r.json();
}

const homePage = document.getElementById('home-page');
const detailPage = document.getElementById('detail-page');
const talentPage = document.getElementById('talent-page');
const rankingsPage = document.getElementById('rankings-page');
const rulesPage = document.getElementById('rules-page');
const galleryPage = document.getElementById('gallery-page');
const adminPage = document.getElementById('admin-page');
const searchInput = document.getElementById('search-input');
const teamTagsContainer = document.getElementById('team-tags');
const cardsContainer = document.getElementById('cards-container');
const resultCount = document.getElementById('result-count');
const emptyState = document.getElementById('empty-state');
const clearFiltersBtn = document.getElementById('clear-filters');
const backBtn = document.getElementById('back-btn');

const navBtns = document.querySelectorAll('.nav-btn');
const talentForm = document.getElementById('talent-form');
const talentResult = document.getElementById('talent-result');
const rankingsList = document.getElementById('rankings-list');

// ── 认证状态 ──
let currentUser = null;
const TOKEN_KEY = 'basketball_auth_token';

function getToken() { return window.BALL_READ_ONLY ? null : localStorage.getItem(TOKEN_KEY); }
function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }
function clearToken() { localStorage.removeItem(TOKEN_KEY); }

function getAuthHeaders() {
    const t = getToken();
    return t ? { 'Content-Type': 'application/json', 'Authorization': `Bearer ${t}` } : { 'Content-Type': 'application/json' };
}

async function checkAuth() {
    const token = getToken();
    if (!token) return;
    try {
        const r = await fetch(`${API_BASE}/api/auth/me`, { headers: { 'Authorization': `Bearer ${token}` } });
        const data = await r.json();
        if (data.success) {
            currentUser = data.user;
            updateAuthUI();
        } else {
            clearToken();
        }
    } catch { /* offline */ }
}

function updateAuthUI() {
    const loginBtn = document.getElementById('login-btn');
    const userInfo = document.getElementById('user-info');
    const userDisplay = document.getElementById('user-display');
    const adminBtn = document.getElementById('admin-nav-btn');
    if (currentUser) {
        loginBtn.classList.add('hidden');
        userInfo.classList.remove('hidden');
        userDisplay.textContent = currentUser.username;
        if (currentUser.isAdmin) {
            adminBtn.classList.remove('hidden');
        } else {
            adminBtn.classList.add('hidden');
        }
    } else {
        loginBtn.classList.remove('hidden');
        userInfo.classList.add('hidden');
        adminBtn.classList.add('hidden');
    }
}

// ── 登录弹窗 ──
function openAuth() {
    if (window.BALL_READ_ONLY) return alert('当前为只读浏览，请使用 HTTPS 安全连接登录。');
    document.getElementById('auth-modal').classList.remove('hidden');
    document.getElementById('auth-error').classList.add('hidden');
    document.getElementById('reg-error').classList.add('hidden');
    showLoginForm();
}

function closeAuth() {
    document.getElementById('auth-modal').classList.add('hidden');
}

function showLoginForm() {
    document.getElementById('auth-title').textContent = '登录';
    document.getElementById('login-form').classList.remove('hidden');
    document.getElementById('register-form').classList.add('hidden');
}

function showRegisterForm() {
    document.getElementById('auth-title').textContent = '注册';
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('register-form').classList.remove('hidden');
}

document.getElementById('login-btn').addEventListener('click', openAuth);
document.getElementById('auth-close').addEventListener('click', closeAuth);
document.getElementById('auth-overlay').addEventListener('click', closeAuth);
document.getElementById('switch-to-register').addEventListener('click', (e) => { e.preventDefault(); showRegisterForm(); });
document.getElementById('switch-to-login').addEventListener('click', (e) => { e.preventDefault(); showLoginForm(); });

document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('auth-error');
    try {
        const r = await fetch(`${API_BASE}/api/auth/login`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await r.json();
        if (data.success) {
            setToken(data.token);
            currentUser = data.user;
            updateAuthUI();
            closeAuth();
        } else {
            errEl.textContent = data.error;
            errEl.classList.remove('hidden');
        }
    } catch {
        errEl.textContent = '无法连接服务器';
        errEl.classList.remove('hidden');
    }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('reg-username').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const errEl = document.getElementById('reg-error');
    try {
        const r = await fetch(`${API_BASE}/api/auth/register`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });
        const data = await r.json();
        if (data.success) {
            errEl.textContent = '注册成功，请登录';
            errEl.className = 'auth-success';
            showLoginForm();
            document.getElementById('login-username').value = username;
        } else {
            errEl.textContent = data.error;
            errEl.className = 'auth-error';
            errEl.classList.remove('hidden');
        }
    } catch {
        errEl.textContent = '无法连接服务器';
        errEl.className = 'auth-error';
        errEl.classList.remove('hidden');
    }
});

document.getElementById('logout-btn').addEventListener('click', () => {
    clearPhotoReviews();
    currentUser = null;
    clearToken();
    updateAuthUI();
    if (adminPage && !adminPage.classList.contains('hidden')) {
        switchPage('home');
        document.querySelector('.nav-btn[data-page="home"]').click();
    }
});

// ── 管理员面板 ──────────────────────────────────────

async function loadAdminData() {
    if (!currentUser || !currentUser.isAdmin) return;
    document.getElementById('admin-subtitle').textContent = '管理员：' + currentUser.username;
    loadAdminUsers();
    loadAdminUploads();
    loadAdminAnalyzes();
    loadAdminSubmissions();
    refreshReviewTab();
}

async function loadAdminUsers() {
    const tbody = document.getElementById('admin-users-tbody');
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center">加载中...</td></tr>';
    try {
        const data = await apiFetch('/api/admin/users');
        if (!data.success) { tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#ff4444">加载失败</td></tr>'; return; }
        tbody.innerHTML = data.users.map(u => `
            <tr>
                <td>${u.id}</td>
                <td><strong>${escapeHTML(u.username)}</strong></td>
                <td>${escapeHTML(u.email || '-')}</td>
                <td><span class="admin-badge ${u.is_admin ? 'admin-badge-yes' : 'admin-badge-no'}">${u.is_admin ? '是' : '否'}</span></td>
                <td>${u.analyze_count}</td>
                <td>${u.created_at}</td>
                <td>
                    ${!u.is_admin ? `<button class="btn-admin-primary" onclick="setAdmin(${u.id})">设为管理员</button>` : ''}
                    <button class="btn-admin-danger" data-name="${escapeHTML(u.username)}" onclick="deleteUser(${u.id}, this.dataset.name)">删除</button>
                </td>
            </tr>
        `).join('');
    } catch { tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#ff4444">请求失败</td></tr>'; }
}

async function loadAdminAnalyzes() {
    const tbody = document.getElementById('admin-analyzes-tbody');
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center">加载中...</td></tr>';
    try {
        const data = await apiFetch('/api/admin/analyzes');
        if (!data.success) { tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#ff4444">加载失败</td></tr>'; return; }
        if (data.analyzes.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">暂无分析记录</td></tr>';
            return;
        }
        tbody.innerHTML = data.analyzes.map(a => `
            <tr>
                <td>${a.id}</td>
                <td>${escapeHTML(a.username || '游客')}</td>
                <td>${escapeHTML(a.matchedStar || '-')}</td>
                <td>${a.totalScore}</td>
                <td>${a.createdAt}</td>
                <td><button class="btn-admin-danger" onclick="deleteAnalyze(${a.id})">删除</button></td>
            </tr>
        `).join('');
    } catch { tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#ff4444">请求失败</td></tr>'; }
}

async function loadAdminUploads() {
    const tbody = document.getElementById('admin-uploads-tbody');
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center">加载中...</td></tr>';
    try {
        const data = await apiFetch('/api/admin/uploads');
        if (!data.success) { tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#ff4444">加载失败</td></tr>'; return; }
        if (data.uploads.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--text-muted)">暂无上传图片</td></tr>';
            return;
        }
        tbody.innerHTML = data.uploads.map(u => `
            <tr>
                <td>${u.id}</td>
                <td><img src="${escapeHTML(mediaSrc(u.file_path))}" style="width:60px;height:60px;object-fit:cover;border-radius:4px;" onerror="this.style.display='none'"></td>
                <td>${escapeHTML(u.player_name)}</td>
                <td>${u.image_type === 'profile' ? '头像' : '动作图'}</td>
                <td>${escapeHTML(u.uploaded_by_name || '游客')}</td>
                <td><span class="admin-badge ${u.status === 'approved' ? 'admin-badge-yes' : 'admin-badge-pending'}">${u.status === 'approved' ? '已采用' : '待审核'}</span></td>
                <td>${u.created_at}</td>
                <td>
                    ${u.status !== 'approved' ? `<button class="btn-admin-primary" onclick="approveUpload(${u.id})">采用</button>` : ''}
                    <button class="btn-admin-danger" onclick="deleteUpload(${u.id})">删除</button>
                </td>
            </tr>
        `).join('');
    } catch { tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#ff4444">请求失败</td></tr>'; }
}

async function approveUpload(uploadId) {
    if (!confirm('确定采用该图片？新头像会显示在首页，之前采用的头像会保留在球星相册中。')) return;
    const data = await apiFetch(`/api/admin/uploads/${uploadId}/approve`, { method: 'POST' });
    if (data.success) {
        alert('已采用！' + (data.path ? ' 图片路径：' + data.path : ''));
        loadAdminUploads();
        // 刷新球员缓存，让首页卡片立即显示新图片
        loadPlayers();
    } else {
        alert('操作失败：' + (data.error || '未知错误'));
    }
}

async function deleteUpload(uploadId) {
    if (!confirm('确定删除该上传记录？图片文件也将被删除。')) return;
    const data = await apiFetch(`/api/admin/uploads/${uploadId}`, { method: 'DELETE' });
    if (data.success) {
        loadAdminUploads();
    } else {
        alert('删除失败：' + (data.error || '未知错误'));
    }
}

async function loadAdminSubmissions() {
    const tbody = document.getElementById('admin-submissions-tbody');
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center">加载中...</td></tr>';
    try {
        const data = await apiFetch('/api/admin/player-submissions');
        if (!data.success) { tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#ff4444">加载失败</td></tr>'; return; }
        if (data.submissions.length === 0) {
            tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text-muted)">暂无球员申请</td></tr>';
            return;
        }
        const statusMap = { pending: '待审核', approved: '已通过', rejected: '已拒绝' };
        const statusClass = { pending: 'admin-badge-pending', approved: 'admin-badge-yes', rejected: 'admin-badge-no' };
        tbody.innerHTML = data.submissions.map(s => `
            <tr>
                <td>${s.id}</td>
                <td><strong>${escapeHTML(s.name)}</strong></td>
                <td>${escapeHTML(s.name_cn || '-')}</td>
                <td>${escapeHTML(s.team || '-')}</td>
                <td>${escapeHTML(s.position || '-')}</td>
                <td>${escapeHTML(s.submitted_by_name || '未知')}</td>
                <td><span class="admin-badge ${statusClass[s.status] || 'admin-badge-pending'}">${statusMap[s.status] || s.status}</span></td>
                <td>${s.created_at}</td>
                <td>
                    ${s.status === 'pending' ? `
                        <button class="btn-admin-primary" onclick="approveSubmission(${s.id})">通过</button>
                        <button class="btn-admin-warn" onclick="rejectSubmission(${s.id})">拒绝</button>
                    ` : ''}
                    <button class="btn-admin-danger" onclick="deleteSubmission(${s.id})">删除</button>
                </td>
            </tr>
        `).join('');
    } catch { tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#ff4444">请求失败</td></tr>'; }
}

async function approveSubmission(subId) {
    if (!confirm('确定通过该球员申请？将添加到球星资料库。')) return;
    const data = await apiFetch(`/api/admin/player-submissions/${subId}/approve`, { method: 'POST' });
    if (data.success) {
        alert('已通过！' + (data.message || ''));
        loadAdminSubmissions();
        loadPlayers();
    } else {
        alert('操作失败：' + (data.error || '未知错误'));
    }
}

async function rejectSubmission(subId) {
    if (!confirm('确定拒绝该球员申请？')) return;
    const data = await apiFetch(`/api/admin/player-submissions/${subId}/reject`, { method: 'POST' });
    if (data.success) {
        loadAdminSubmissions();
    } else {
        alert('操作失败：' + (data.error || '未知错误'));
    }
}

async function deleteSubmission(subId) {
    if (!confirm('确定删除该提交记录？')) return;
    const data = await apiFetch(`/api/admin/player-submissions/${subId}`, { method: 'DELETE' });
    if (data.success) {
        loadAdminSubmissions();
    } else {
        alert('删除失败：' + (data.error || '未知错误'));
    }
}

async function setAdmin(userId) {
    if (!confirm('确定将该用户设为管理员？')) return;
    const data = await apiFetch(`/api/admin/user/${userId}/set-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isAdmin: true })
    });
    if (data.success) loadAdminUsers();
}

async function deleteUser(userId, username) {
    if (!confirm(`确定删除用户"${username}"及其所有数据？此操作不可恢复！`)) return;
    const data = await apiFetch(`/api/admin/user/${userId}`, { method: 'DELETE' });
    if (data.success) loadAdminUsers();
}

async function deleteAnalyze(analyzeId) {
    if (!confirm(`确定删除该分析记录？`)) return;
    const data = await apiFetch(`/api/admin/analyze/${analyzeId}`, { method: 'DELETE' });
    if (data.success) loadAdminAnalyzes();
}

document.querySelectorAll('.admin-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.add('hidden'));
        tab.classList.add('active');
        document.getElementById(tab.dataset.tab).classList.remove('hidden');
        window.scrollTo(0, 0);
        refreshReviewTab();
    });
});

document.getElementById('back-from-admin').addEventListener('click', () => {
    switchPage('home');
    document.querySelector('.nav-btn[data-page="home"]').click();
});

// Make admin functions globally accessible for onclick
window.setAdmin = setAdmin;
window.deleteUser = deleteUser;
window.deleteAnalyze = deleteAnalyze;
window.approveUpload = approveUpload;
window.deleteUpload = deleteUpload;
window.approveSubmission = approveSubmission;
window.rejectSubmission = rejectSubmission;
window.deleteSubmission = deleteSubmission;

navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (btn.dataset.external !== undefined) return;
        const page = btn.dataset.page;
        switchPage(page);
        navBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const nextHash = `#${page}`;
        if (window.location.hash !== nextHash) {
            window.history.replaceState(null, '', nextHash);
        }
    });
});

function navigateFromHash() {
    const requestedPage = window.location.hash.slice(1) || 'home';
    const allowedPages = new Set(['home', 'talent', 'rankings', 'rules', 'gallery', 'admin']);
    const page = allowedPages.has(requestedPage) ? requestedPage : 'home';
    if (page === 'admin' && (!currentUser || !currentUser.isAdmin)) {
        document.querySelector('.nav-btn[data-page="home"]').click();
        if (!currentUser) openAuth();
        return;
    }
    const button = document.querySelector(`.nav-btn[data-page="${page}"]`);
    if (button) button.click();
}

function switchPage(page) {
    homePage.classList.add('hidden');
    detailPage.classList.add('hidden');
    talentPage.classList.add('hidden');
    rankingsPage.classList.add('hidden');
    rulesPage.classList.add('hidden');
    galleryPage.classList.add('hidden');
    if (adminPage) adminPage.classList.add('hidden');

    if (page === 'home') {
        homePage.classList.remove('hidden');
    } else if (page === 'talent') {
        talentPage.classList.remove('hidden');
    } else if (page === 'rankings') {
        rankingsPage.classList.remove('hidden');
        const activeTab = document.querySelector('.rankings-tab.active');
        if (activeTab && activeTab.dataset.view === 'lineup') {
            document.getElementById('rankings-list').classList.add('hidden');
            document.getElementById('lineup-view').classList.remove('hidden');
            loadLineup();
        } else {
            document.getElementById('rankings-list').classList.remove('hidden');
            document.getElementById('lineup-view').classList.add('hidden');
            loadRankings();
        }
    } else if (page === 'rules') {
        rulesPage.classList.remove('hidden');
    } else if (page === 'gallery') {
        galleryPage.classList.remove('hidden');
        loadGallery();
    } else if (page === 'admin') {
        if (!currentUser?.isAdmin) return switchPage('home');
        adminPage.classList.remove('hidden');
        window.scrollTo(0, 0);
        loadAdminData();
    }
}

// ── 球场回忆图库 ────────────────────────────────────

function formatGalleryDate(value) {
    if (!value) return '';
    const parts = value.split('-');
    return parts.length === 3 ? `${parts[0]}年${Number(parts[1])}月${Number(parts[2])}日` : value;
}

function createMemoryCard(photo) {
    const card = document.createElement('article');
    card.className = 'memory-card';

    const image = document.createElement('img');
    image.className = 'memory-card-image';
    if (photo.file_path) image.src = mediaSrc(photo.file_path);
    image.alt = photo.title;
    image.loading = 'lazy';

    const body = document.createElement('div');
    body.className = 'memory-card-body';

    const meta = document.createElement('div');
    meta.className = 'memory-card-meta';
    if (photo.game_date) {
        const dateText = document.createElement('span');
        dateText.textContent = `📅 ${formatGalleryDate(photo.game_date)}`;
        meta.appendChild(dateText);
    }
    if (photo.location) {
        const locationText = document.createElement('span');
        locationText.textContent = `📍 ${photo.location}`;
        meta.appendChild(locationText);
    }

    const title = document.createElement('h3');
    title.textContent = photo.title;
    body.append(meta, title);

    if (photo.description) {
        const description = document.createElement('p');
        description.className = 'memory-description';
        description.textContent = photo.description;
        body.appendChild(description);
    }

    const author = document.createElement('div');
    author.className = 'memory-author';
    author.textContent = `由 ${photo.uploaded_by_name} 留下`;
    body.appendChild(author);
    card.append(image, body);
    return card;
}

async function loadGallery() {
    const grid = document.getElementById('gallery-grid');
    const count = document.getElementById('gallery-count');
    const empty = document.getElementById('gallery-empty');
    count.textContent = '正在加载照片……';

    try {
        const response = await fetch(`${API_BASE}/api/gallery`);
        const result = await response.json();
        if (!response.ok || !result.success) {
            throw new Error(result.error || '图库加载失败');
        }

        grid.replaceChildren();
        result.photos.forEach(photo => grid.appendChild(createMemoryCard(photo)));
        count.textContent = `共 ${result.photos.length} 张回忆`;
        empty.classList.toggle('hidden', result.photos.length !== 0);
    } catch (error) {
        grid.replaceChildren();
        empty.classList.add('hidden');
        count.textContent = error.message || '图库加载失败，请稍后重试';
    }
}

function setGalleryMessage(text, type) {
    const message = document.getElementById('gallery-form-message');
    message.textContent = text;
    message.className = `gallery-form-message ${type}`;
}

function closeGalleryForm() {
    document.getElementById('gallery-upload-form').classList.add('hidden');
    document.getElementById('gallery-form-message').className = 'gallery-form-message hidden';
}

function setupGallery() {
    const toggle = document.getElementById('gallery-upload-toggle');
    const form = document.getElementById('gallery-upload-form');
    const fileInput = document.getElementById('gallery-file');
    const fileLabel = document.getElementById('gallery-file-label');
    const preview = document.getElementById('gallery-preview');
    const dateInput = document.getElementById('gallery-date');

    dateInput.max = new Date().toISOString().slice(0, 10);

    toggle.addEventListener('click', () => {
        if (!currentUser) {
            openAuth();
            return;
        }
        form.classList.toggle('hidden');
        if (!form.classList.contains('hidden')) {
            document.getElementById('gallery-title').focus();
        }
    });

    document.getElementById('gallery-form-close').addEventListener('click', closeGalleryForm);
    document.getElementById('gallery-refresh').addEventListener('click', loadGallery);

    fileInput.addEventListener('change', () => {
        const file = fileInput.files[0];
        preview.classList.add('hidden');
        if (!file) {
            fileLabel.textContent = '点击选择照片';
            return;
        }
        if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
            fileInput.value = '';
            fileLabel.textContent = '点击选择照片';
            setGalleryMessage('请选择不超过 5MB 的图片文件', 'error');
            return;
        }
        fileLabel.textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`;
        preview.src = URL.createObjectURL(file);
        preview.classList.remove('hidden');
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!currentUser) {
            openAuth();
            return;
        }

        const submit = document.getElementById('gallery-submit');
        const formData = new FormData(form);
        submit.disabled = true;
        submit.textContent = '正在保存……';

        try {
            const response = await fetch(`${API_BASE}/api/gallery`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${getToken()}` },
                body: formData
            });
            const result = await response.json();
            if (!response.ok || !result.success) {
                throw new Error(result.error || '上传失败');
            }

            setGalleryMessage('已提交审核，管理员通过后照片会出现在回忆图库。', 'success');
            form.reset();
            preview.removeAttribute('src');
            preview.classList.add('hidden');
            fileLabel.textContent = '点击选择照片';
        } catch (error) {
            setGalleryMessage(error.message || '上传失败，请稍后再试', 'error');
        } finally {
            submit.disabled = false;
            submit.textContent = '提交照片审核';
        }
    });
}

async function loadPlayers() {
    try {
        const data = await fetchPlayers();
        // 静态素材跟随页面，投稿图片保留云存储签名地址。
        players = data.map(p => ({
            ...p,
            profileImage: mediaSrc(p.profileImage),
            actionGif: mediaSrc(p.actionGif)
        }));
        filteredPlayers = [...players];
        renderTeamTags();
        renderCards();
    } catch (error) {
        console.error('加载数据失败:', error);
        resultCount.textContent = '球星资料暂时无法加载，请稍后重试';
    }
}

function renderTeamTags() {
    const teams = ['全部', ...new Set(players.map(p => p.teamAbbr))];
    
    teamTagsContainer.innerHTML = teams.map(team => `
        <button class="team-tag ${team === selectedTeam ? 'active' : ''}" data-team="${escapeHTML(team)}">
            ${escapeHTML(team)}
        </button>
    `).join('');
    
    teamTagsContainer.querySelectorAll('.team-tag').forEach(tag => {
        tag.addEventListener('click', () => {
            const team = tag.dataset.team;
            if (selectedTeam === team && team !== '全部') {
                selectedTeam = '全部';
            } else {
                selectedTeam = team;
            }
            updateTeamTagsUI();
            filterPlayers();
        });
    });
}

function updateTeamTagsUI() {
    teamTagsContainer.querySelectorAll('.team-tag').forEach(tag => {
        tag.classList.toggle('active', tag.dataset.team === selectedTeam);
    });
}

function filterPlayers() {
    filteredPlayers = players.filter(player => {
        const matchesSearch = searchQuery === '' ||
            player.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (player.nickname && player.nickname.toLowerCase().includes(searchQuery.toLowerCase())) ||
            (player.nameCn && player.nameCn.toLowerCase().includes(searchQuery.toLowerCase()));
        
        const matchesTeam = selectedTeam === '全部' || player.teamAbbr === selectedTeam;
        
        return matchesSearch && matchesTeam;
    });
    
    renderCards();
}

function debounce(func, delay) {
    return function(...args) {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => func.apply(this, args), delay);
    };
}

const debouncedFilter = debounce(() => {
    searchQuery = searchInput.value.trim();
    filterPlayers();
}, 300);

function renderCards() {
    resultCount.innerHTML = `找到 <strong>${filteredPlayers.length}</strong> 位球星`;
    
    if (filteredPlayers.length === 0) {
        cardsContainer.innerHTML = '';
        emptyState.classList.remove('hidden');
        return;
    }
    
    emptyState.classList.add('hidden');
    
    cardsContainer.innerHTML = filteredPlayers.map(player => `
        <article class="card" data-id="${player.id}">
            <div class="card-image-wrapper">
                <div class="card-loading" id="loading-${player.id}">加载中...</div>
                <img class="card-image" 
                     src="${escapeHTML(player.profileImage)}"
                     alt="${escapeHTML(player.name)}"
                     onload="this.previousElementSibling.style.display='none'"
                     onerror="this.previousElementSibling.textContent='图片未找到'">
            </div>
            <div class="card-content">
                <h3 class="card-name">${escapeHTML(player.name)}</h3>
                ${player.nickname ? `<div class="card-nickname">"${escapeHTML(player.nickname)}"</div>` : ''}
                <div class="card-team">
                    <span class="team-abbr">${escapeHTML(player.teamAbbr)}</span>
                    ${escapeHTML(player.team)}
                </div>
            </div>
        </article>
    `).join('');
    
    cardsContainer.querySelectorAll('.card').forEach(card => {
        card.addEventListener('click', () => {
            const id = parseInt(card.dataset.id);
            const player = players.find(p => p.id === id);
            if (player) showDetail(player);
        });
    });
}

let albumRequest;

async function showAlbum(player) {
    albumRequest?.abort();
    const request = new AbortController();
    albumRequest = request;
    const image = document.getElementById('detail-image');
    const loading = document.getElementById('detail-image-loading');
    const open = document.getElementById('album-open');
    const position = document.getElementById('album-position');
    const strip = document.getElementById('album-thumbnails');
    const retry = document.getElementById('album-retry');
    const viewer = document.getElementById('album-viewer');
    const large = document.getElementById('album-large');
    const previous = document.getElementById('album-prev');
    const next = document.getElementById('album-next');
    const caption = document.getElementById('album-caption');
    let photos = [player.profileImage];
    let selected = 0;

    function select(index) {
        strip.children[selected]?.removeAttribute('aria-current');
        selected = (index + photos.length) % photos.length;
        const thumb = strip.children[selected];
        if (thumb) {
            thumb.setAttribute('aria-current', 'true');
            strip.scrollLeft = thumb.offsetLeft - (strip.clientWidth - thumb.offsetWidth) / 2;
        }
        if (image.getAttribute('src') !== photos[selected]) {
            loading.textContent = '加载中…';
            loading.style.display = 'flex';
            image.src = photos[selected];
        }
        image.alt = player.name + ' · ' + (selected === 0 ? '当前头像' : '历史照片 ' + selected);
        const count = (selected + 1) + ' / ' + photos.length;
        position.textContent = photos.length > 1 ? '球星相册  ' + count : '查看大图';
        previous.hidden = next.hidden = photos.length < 2;
        caption.textContent = image.alt + '  ' + count;
        if (viewer.open) {
            large.alt = image.alt;
            large.src = photos[selected];
        }
    }

    image.onload = () => loading.style.display = 'none';
    image.onerror = () => loading.textContent = '照片加载失败';
    open.onclick = () => {
        viewer.showModal();
        select(selected);
    };
    document.getElementById('album-close').onclick = () => viewer.close();
    previous.onclick = () => select(selected - 1);
    next.onclick = () => select(selected + 1);
    viewer.onkeydown = event => {
        if (event.key === 'ArrowLeft') previous.click();
        if (event.key === 'ArrowRight') next.click();
    };
    strip.replaceChildren();
    strip.classList.add('hidden');
    retry.classList.add('hidden');
    retry.onclick = () => showAlbum(player);
    select(0);

    try {
        const response = await fetch(`${API_BASE}/api/players/${player.id}/photos`, {
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(8000)])
        });
        const data = await response.json();
        if (request.signal.aborted) return;
        if (!response.ok || !data.success || !Array.isArray(data.photos)) throw Error();
        const urls = data.photos.map(mediaSrc).filter(Boolean);
        if (!urls.length) return;
        if (player.profileImage.split('?v=')[0] === urls[0]) urls[0] = player.profileImage;
        photos = urls;
        if (photos.length > 1) {
            photos.forEach((url, index) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.onclick = () => select(index);
                const photo = new Image();
                photo.loading = 'lazy';
                photo.alt = index === 0 ? '当前头像' : '历史照片 ' + index;
                photo.src = url;
                button.append(photo);
                strip.append(button);
            });
            strip.classList.remove('hidden');
        }
        select(0);
    } catch {
        if (!request.signal.aborted) retry.classList.remove('hidden');
    }
}

function showDetail(player) {
    homePage.classList.add('hidden');
    detailPage.classList.remove('hidden');
    window.scrollTo(0, 0);
    
    showAlbum(player);
    const detailGif = document.getElementById('detail-gif');
    const gifLoading = document.getElementById('gif-loading');
    
    gifLoading.style.display = 'flex';
    
    // 检测是否是真实 GIF，静态图则应用 Ken Burns 动画
    const isRealGif = player.actionGif.split('?', 1)[0].endsWith('.gif');
    detailGif.classList.toggle('action-still', !isRealGif);

    detailGif.src = player.actionGif;
    detailGif.alt = player.actionDescription;
    detailGif.onload = () => gifLoading.style.display = 'none';
    detailGif.onerror = () => gifLoading.textContent = 'GIF未找到';
    
    document.getElementById('detail-name').textContent = player.name;
    document.getElementById('detail-nickname').textContent = player.nickname ? `"${player.nickname}"` : '';
    document.getElementById('detail-team').textContent = player.team;
    document.getElementById('detail-position').textContent = player.position;
    document.getElementById('detail-height').textContent = player.height;
    document.getElementById('detail-weight').textContent = player.weight;
    document.getElementById('detail-honors').textContent = player.honors;
    document.getElementById('detail-action-desc').textContent = player.actionDescription;
    const summaryWrap = document.getElementById('detail-profile-summary-wrap');
    document.getElementById('detail-profile-summary').textContent = player.profileSummary || '';
    summaryWrap.classList.toggle('hidden', !player.profileSummary);
}

function showHome() {
    detailPage.classList.add('hidden');
    homePage.classList.remove('hidden');
    window.scrollTo(0, 0);
}

function clearFilters() {
    searchInput.value = '';
    searchQuery = '';
    selectedTeam = '全部';
    updateTeamTagsUI();
    filterPlayers();
}

talentForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    // 未登录不能填写数据
    if (!currentUser) {
        openAuth();
        return;
    }

    const formData = new FormData(talentForm);
    const data = {
        nickname: formData.get('nickname'),
        height: parseFloat(formData.get('height')),
        weight: parseFloat(formData.get('weight')),
        armSpan: formData.get('armSpan') ? parseFloat(formData.get('armSpan')) : null,
        verticalJump: formData.get('verticalJump') ? parseFloat(formData.get('verticalJump')) : 65,
        runningJump: formData.get('runningJump') ? parseFloat(formData.get('runningJump')) : 80,
        position: formData.get('position') || null,
        playStyle: formData.getAll('playStyle'),
        useAI: formData.get('useAI') === 'on'
    };
    
    try {
        const response = await fetch(`${API_BASE}/api/analyze`, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(data)
        });
        
        const result = await response.json();
        
        if (result.success) {
            showTalentResult(result.result);
        } else {
            alert('分析失败: ' + result.error);
        }
    } catch (error) {
        console.error('请求失败:', error);
        alert('无法连接分析服务，请稍后重试');
    }
});

function showTalentResult(result) {
    talentResult.classList.remove('hidden');
    
    const activeStar = result.matchedStarActive || {};
    const funStar = result.matchedStarFun || {};
    
    document.getElementById('result-star-active').textContent = 
        activeStar.nickname ? `${activeStar.name} "${activeStar.nickname}"` : activeStar.name || '未知';
    document.getElementById('result-star-desc').textContent = activeStar.description || '';
    
    document.getElementById('result-star-fun').textContent = 
        funStar.nickname ? `${funStar.nickname}` : funStar.name || '未知';
    document.getElementById('result-star-fun-desc').textContent = funStar.description || '';
    
    const scores = result.scores || {};
    const scoreNames = { shooting: '投射', speed: '速度', iq: '球商', handling: '运球', defense: '防守' };
    
    const scoreBars = document.getElementById('score-bars');
    scoreBars.innerHTML = Object.entries(scores).map(([key, value]) => `
        <div class="score-bar">
            <span class="score-label">${scoreNames[key] || key}</span>
            <div class="score-track">
                <div class="score-fill" style="width: ${value}%"></div>
            </div>
            <span class="score-value">${value}</span>
        </div>
    `).join('');
    
    const comments = result.comments || {};
    const commentsList = document.getElementById('comments-list');
    commentsList.innerHTML = Object.entries(comments).map(([key, text]) => `
        <div class="comment-item">${escapeHTML(text)}</div>
    `).join('');

    renderAIReport(result.aiReport, result.aiStatus);
    
    talentResult.scrollIntoView({ behavior: 'smooth' });
}

function fillTextList(elementId, items) {
    const list = document.getElementById(elementId);
    list.replaceChildren();
    (items || []).forEach(item => {
        const li = document.createElement('li');
        li.textContent = item;
        list.appendChild(li);
    });
}

function fillTemplateTags(elementId, items) {
    const container = document.getElementById(elementId);
    container.replaceChildren();
    (items || []).forEach(item => {
        const tag = document.createElement('span');
        tag.className = 'ai-template-tag';
        tag.textContent = item;
        container.appendChild(tag);
    });
}

function renderAIReport(report, status) {
    const reportElement = document.getElementById('ai-report');
    const unavailable = document.getElementById('ai-unavailable');

    if (!report) {
        reportElement.classList.add('hidden');
        unavailable.textContent = status?.message || '本次没有生成 AI 报告';
        unavailable.classList.remove('hidden');
        return;
    }

    unavailable.classList.add('hidden');
    reportElement.classList.remove('hidden');
    document.getElementById('ai-model-badge').textContent = report.model || 'AI Coach';
    document.getElementById('ai-summary').textContent = report.summary || '';
    document.getElementById('ai-encouragement').textContent = report.encouragement || '';
    fillTextList('ai-strengths', report.strengths);
    fillTextList('ai-improvements', report.improvements);

    const template = report.generatedTemplate || {};
    const templateElement = document.getElementById('ai-generated-template');
    if (template.name) {
        templateElement.classList.remove('hidden');
        document.getElementById('ai-template-position').textContent = template.position || '';
        document.getElementById('ai-template-name').textContent = template.name;
        document.getElementById('ai-template-nickname').textContent =
            template.nickname ? `「${template.nickname}」` : '';
        document.getElementById('ai-template-archetype').textContent = template.archetype || '';
        document.getElementById('ai-template-description').textContent = template.description || '';
        document.getElementById('ai-template-path').textContent = template.developmentPath || '';
        fillTemplateTags('ai-template-styles', template.playStyle);
        fillTemplateTags('ai-template-moves', template.signatureMoves);
    } else {
        templateElement.classList.add('hidden');
    }

    const plan = document.getElementById('ai-training-plan');
    plan.replaceChildren();
    (report.trainingPlan || []).forEach(item => {
        const card = document.createElement('article');
        card.className = 'ai-training-item';

        const title = document.createElement('strong');
        title.textContent = item.title;
        const frequency = document.createElement('span');
        frequency.className = 'ai-training-frequency';
        frequency.textContent = item.frequency;
        const detail = document.createElement('p');
        detail.textContent = item.detail;

        card.append(title, frequency, detail);
        plan.appendChild(card);
    });
}

document.getElementById('retry-btn').addEventListener('click', () => {
    talentResult.classList.add('hidden');
    talentForm.reset();
    window.scrollTo({ top: 0, behavior: 'smooth' });
});

async function loadRankings() {
    try {
        const response = await fetch(`${API_BASE}/api/rankings?limit=20`);
        const data = await response.json();

        if (data.success && data.data.length > 0) {
            renderRankings(data.data);
        } else {
            rankingsList.innerHTML = '<div class="empty-state"><p class="empty-text">暂无数据，快去提交你的天赋分析吧！</p></div>';
        }
    } catch (error) {
        rankingsList.innerHTML = '<div class="empty-state"><p class="empty-text">无法连接后端服务</p></div>';
    }
}

async function loadLineup() {
    const posNames = { PG: '控球后卫', SG: '得分后卫', SF: '小前锋', PF: '大前锋', C: '中锋' };
    try {
        const res = await fetch(`${API_BASE}/api/rankings/lineup`);
        const data = await res.json();
        if (!data.success || !data.data) return;

        // 重置为空状态
        for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
            const el = document.getElementById(`lineup-${pos}`);
            el.innerHTML = `
                <div class="court-player-icon">🏀</div>
                <div class="court-player-name">无数据</div>
                <div class="court-player-score"></div>
            `;
            el.onclick = null;
        }

        data.data.forEach(item => {
            const el = document.getElementById(`lineup-${item.position}`);
            if (!el) return;
            el.innerHTML = `
                <div class="court-player-icon">⭐</div>
                <div class="court-player-name">${escapeHTML(item.nickname)}</div>
                <div class="court-player-score">${item.totalScore} 分 · ${posNames[item.position] || item.position}</div>
            `;
            el.onclick = () => {
                const userId = item.userId;
                loadUserDetail(userId);
            };
        });
    } catch (e) {
        console.error('加载阵容失败', e);
    }
}

function renderRankings(rankings) {
    rankingsList.innerHTML = rankings.map(item => `
        <div class="rank-item" data-user-id="${item.userId}">
            <div class="rank-number">${item.rank}</div>
            <div class="rank-info">
                <div class="rank-name">${escapeHTML(item.nickname)}</div>
                <div class="rank-meta">${item.height}cm | ${item.weight}kg | ${escapeHTML(item.position || '未知位置')}</div>
            </div>
            <div class="rank-score">${item.totalScore}</div>
        </div>
    `).join('');
    
    rankingsList.querySelectorAll('.rank-item').forEach(item => {
        item.addEventListener('click', () => {
            const userId = item.dataset.userId;
            loadUserDetail(userId);
        });
    });
}

async function loadUserDetail(userId) {
    try {
        const response = await fetch(`${API_BASE}/api/user/${userId}`);
        const result = await response.json();
        
        if (result.success) {
            showUserDetail(result.data);
        } else {
            alert('获取用户详情失败');
        }
    } catch (error) {
        console.error('请求失败:', error);
        alert('无法连接后端服务');
    }
}

function showUserDetail(data) {
    rankingsPage.classList.add('hidden');
    document.getElementById('user-detail-page').classList.remove('hidden');
    window.scrollTo(0, 0);
    
    const user = data.user;
    const talent = data.talent;
    
    document.getElementById('user-detail-name').textContent = user.nickname;
    document.getElementById('user-detail-height').textContent = `${user.height} cm`;
    document.getElementById('user-detail-weight').textContent = `${user.weight} kg`;
    document.getElementById('user-detail-armspan').textContent = user.armSpan ? `${user.armSpan} cm` : '未填写';
    document.getElementById('user-detail-position').textContent = user.position || '未填写';
    document.getElementById('user-detail-vertical').textContent = user.verticalJump ? `${user.verticalJump} cm` : '未填写';
    document.getElementById('user-detail-running').textContent = user.runningJump ? `${user.runningJump} cm` : '未填写';
    document.getElementById('user-detail-styles').textContent = user.playStyle && user.playStyle.length > 0 ? user.playStyle.join('、') : '未填写';
    
    if (talent) {
        const activeStar = talent.matchedStarActive || {};
        document.getElementById('matched-star-name').textContent = activeStar.name || '未知球星';
        document.getElementById('matched-star-nickname').textContent = activeStar.nickname ? `"${activeStar.nickname}"` : '';
        document.getElementById('matched-star-desc').textContent = activeStar.description || '';
        
        const scores = talent.scores || {};
        const scoreNames = { shooting: '投射', speed: '速度', iq: '球商', handling: '运球', defense: '防守' };
        
        const scoreBars = document.getElementById('user-score-bars');
        scoreBars.innerHTML = Object.entries(scores).map(([key, value]) => `
            <div class="score-bar">
                <span class="score-label">${scoreNames[key] || key}</span>
                <div class="score-track">
                    <div class="score-fill" style="width: ${value}%"></div>
                </div>
                <span class="score-value">${value}</span>
            </div>
        `).join('');
        
        const comments = talent.comments || {};
        const commentsEl = document.getElementById('user-comments');
        commentsEl.innerHTML = Object.entries(comments).map(([key, text]) => `
            <div class="comment-item">${escapeHTML(text)}</div>
        `).join('');

        const savedTemplate = talent.aiReport?.generatedTemplate;
        const templateSection = document.getElementById('user-ai-template');
        if (savedTemplate?.name) {
            templateSection.classList.remove('hidden');
            document.getElementById('user-ai-template-name').textContent = savedTemplate.name;
            document.getElementById('user-ai-template-nickname').textContent =
                [savedTemplate.nickname, savedTemplate.position].filter(Boolean).join(' · ');
            document.getElementById('user-ai-template-desc').textContent =
                savedTemplate.description || savedTemplate.archetype || '';
        } else {
            templateSection.classList.add('hidden');
        }
    }
}

document.getElementById('back-to-rankings').addEventListener('click', () => {
    document.getElementById('user-detail-page').classList.add('hidden');
    rankingsPage.classList.remove('hidden');
});

// ── 阵容 Tab 切换 ──
document.querySelectorAll('.rankings-tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.rankings-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const view = tab.dataset.view;
        if (view === 'lineup') {
            document.getElementById('rankings-list').classList.add('hidden');
            document.getElementById('lineup-view').classList.remove('hidden');
            loadLineup();
        } else {
            document.getElementById('rankings-list').classList.remove('hidden');
            document.getElementById('lineup-view').classList.add('hidden');
            loadRankings();
        }
    });
});

function init() {
    searchInput.addEventListener('input', debouncedFilter);
    clearFiltersBtn.addEventListener('click', clearFilters);
    backBtn.addEventListener('click', showHome);
    setupGallery();

    loadPlayers();
    checkAuth().then(() => {
        navigateFromHash();
        if (!currentUser && !window.BALL_READ_ONLY) {
            openAuth();
        }
    });
}

window.addEventListener('hashchange', navigateFromHash);
document.addEventListener('DOMContentLoaded', init);
