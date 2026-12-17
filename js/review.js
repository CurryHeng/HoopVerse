// The admin API enforces permissions. Only send local preview requests to Flask.
function refreshReviewTab() {
    const tab = document.querySelector('.admin-tab.active')?.dataset.tab;
    if (tab === 'admin-gallery') loadPhotoReviews();
    if (tab === 'admin-publish') loadPublications();
}

async function reviewRequest(path, body) {
    const options = body ? {method: 'POST', body: JSON.stringify(body)} : {};
    const result = await apiFetch('/api/admin/' + path, options);
    if (!result.success) throw new Error(result.error || '操作失败，请刷新重试');
    return result;
}

function actionButton(label, handler, danger = false) {
    const button = document.createElement('button');
    button.className = danger ? 'btn-admin-danger' : 'btn-admin-primary';
    button.textContent = label;
    button.onclick = handler;
    return button;
}

const reviewGrid = document.getElementById('review-photos');
const reviewMessage = document.getElementById('review-message');
document.getElementById('review-refresh').onclick = () => loadPhotoReviews();
let reviewLoad = 0;
function clearPhotoReviews() {
    reviewLoad++;
    reviewGrid.querySelectorAll('img[data-preview]').forEach(image => URL.revokeObjectURL(image.dataset.preview));
    reviewGrid.replaceChildren();
}

async function loadPhotoReviews() {
    const refresh = document.getElementById('review-refresh');
    refresh.disabled = true;
    clearPhotoReviews();
    const request = reviewLoad;
    reviewMessage.textContent = '正在加载待审照片…';
    try {
        const {photos} = await reviewRequest('gallery');
        if (request !== reviewLoad) return;
        reviewMessage.textContent = photos.length ? '本页待审 ' + photos.length + ' 张，点击图片可查看原图。' : '暂无待审核照片';
        for (const photo of photos) {
            const local = !API_BASE && /^\/uploads\/game_[\w-]+\.\w+$/.test(photo.file_path);
            const card = createMemoryCard(local ? {...photo, file_path: ''} : photo);
            const image = card.querySelector('img');
            const actions = document.createElement('div');
            actions.className = 'review-toolbar';
            const approve = actionButton('通过', () => reviewPhoto(photo, actions, 'approve'));
            approve.disabled = true;
            image.onload = () => { approve.disabled = false; };
            image.onerror = () => { image.alt = '预览失败，请刷新重试'; };
            image.style.cursor = 'zoom-in';
            image.onclick = () => { if (!approve.disabled) window.open(image.src, '_blank', 'noopener,noreferrer'); };
            actions.append(approve, actionButton('拒绝', () => reviewPhoto(photo, actions, 'reject'), true));
            card.querySelector('.memory-card-body').append(actions);
            reviewGrid.append(card);
            if (local) {
                const response = await fetch(photo.file_path, {headers: getAuthHeaders()});
                if (!response.ok) continue;
                const blob = await response.blob();
                if (request !== reviewLoad) return;
                const url = URL.createObjectURL(blob);
                image.src = url;
                image.dataset.preview = url;
            }
        }
    } catch (error) {
        reviewMessage.textContent = error.message;
    } finally {
        refresh.disabled = false;
    }
}

async function reviewPhoto(photo, actions, action) {
    const prompt = action === 'approve' ? '通过后照片和文字将公开展示。' : '拒绝后将删除这张照片。';
    if (!confirm('《' + photo.title + '》' + prompt + '确定继续？')) return;
    for (const button of actions.children) button.disabled = true;
    try {
        const result = await reviewRequest('gallery/' + photo.id + '/' + action, {});
        if (result.warning) alert(result.warning);
    } catch (error) {
        alert(error.message);
    } finally {
        if (currentUser?.isAdmin) await loadPhotoReviews();
    }
}

const publishMessage = document.getElementById('publish-message');
const publishRows = document.getElementById('publish-rows');
const publishAll = document.getElementById('publish-all');
const verifyAll = document.getElementById('verify-all');
const publishRefresh = document.getElementById('publish-refresh');
publishRefresh.onclick = () => loadPublications();
let publishing = false;

async function loadPublications(message = '') {
    if (publishing) return;
    publishRows.replaceChildren();
    publishAll.disabled = verifyAll.disabled = publishRefresh.disabled = true;
    publishMessage.textContent = '正在比对 GitHub 静态资料…';
    try {
        if (!API_BASE) throw new Error('本地 Flask 只管理本机资料，请在云端网站发布球星。');
        const {players} = await reviewRequest('publications');
        const pending = players.filter(p => p.status === 'pending');
        const verify = players.filter(p => p.status === 'verify');
        publishAll.disabled = !pending.length;
        verifyAll.disabled = !verify.length;
        publishAll.onclick = () => runPublication(pending);
        verifyAll.onclick = () => runPublication(verify);
        const labels = {pending: '待发布', verify: '已提交，待验证', published: '已发布'};
        publishMessage.textContent = message || ('待发布 ' + pending.length + ' 位，待验证 ' + verify.length + ' 位');
        for (const p of [...pending, ...verify, ...players.filter(p => p.status === 'published')]) {
            const row = publishRows.insertRow();
            row.insertCell().textContent = p.name;
            const images = p.images.map(slot => slot === 'profileImage' ? '头像' : '动作图');
            row.insertCell().textContent = ['资料', ...images].join('、');
            const badge = document.createElement('span');
            badge.className = 'admin-badge admin-badge-' + (p.status === 'published' ? 'yes' : 'pending');
            badge.textContent = labels[p.status];
            row.insertCell().append(badge);
            const action = row.insertCell();
            if (p.status !== 'published') {
                action.append(actionButton(p.status === 'pending' ? '发布到 GitHub' : '验证并清理', () => runPublication([p])));
            } else {
                const link = document.createElement('a');
                link.href = 'https://github.com/CurryHeng/HoopVerse/blob/gh-pages/data/players.json';
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = '查看资料';
                action.append(link);
            }
        }
    } catch (error) {
        publishMessage.textContent = [message, error.message].filter(Boolean).join(' ');
    } finally {
        publishRefresh.disabled = false;
    }
}

async function runPublication(players) {
    const verify = players[0].status === 'verify';
    const label = verify ? '验证线上图片并清理云端副本' : '将已审核的资料和图片公开发布到 GitHub';
    const subject = players.length === 1 ? players[0].name : players.length + ' 位球星';
    if (publishing || !confirm(subject + '，确定' + label + '？')) return;
    publishing = true;
    document.querySelectorAll('#admin-publish button').forEach(button => { button.disabled = true; });
    let done = 0;
    const warnings = new Set();
    try {
        // Bound each cloud function request to five players, resume from the repository on failure.
        while (done < players.length) {
            publishMessage.textContent = (verify ? '正在验证' : '正在提交') + '，已处理 ' + done + ' / ' + players.length;
            const batch = players.slice(done, done + 5).map(({id, revision}) => ({id, revision}));
            const result = await reviewRequest('publications' + (verify ? '/verify' : ''), {players: batch});
            if (result.warning) warnings.add(result.warning);
            done += batch.length;
        }
    } catch (error) {
        warnings.add(error.message);
    } finally {
        publishing = false;
        if (verify) { loadPlayers(); loadAdminUploads(); }
        const outcome = done === players.length ? (verify ? '验证完成' : 'GitHub 提交完成') : '操作中断';
        await loadPublications([outcome + '，已处理 ' + done + ' 位。', ...warnings].join(' '));
    }
}
