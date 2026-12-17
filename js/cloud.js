// Local development still uses Flask. Deployed API calls use the HTTPS gateway.
if (location.hostname === 'basketball.curry.xin') {
    window.API_BASE = 'https://basketball-d2gqfnno6445cd25f-1563337457.ap-shanghai.app.tcloudbase.com';
    if (location.protocol !== 'https:') {
        window.BALL_READ_ONLY = true;
        const notice = document.createElement('div');
        notice.setAttribute('role', 'status');
        notice.style.cssText = 'padding:10px;text-align:center;background:#382614;color:#ffe3bf';
        notice.textContent = '当前为只读浏览。登录、分析和上传需要 HTTPS 安全连接。';
        document.querySelector('.main-nav').after(notice);
        document.querySelectorAll('#unsplash-key,#pexels-key,#save-config').forEach(el => el.disabled = true);
        document.querySelectorAll('input[type=password]').forEach(input => {
            input.disabled = true;
            input.placeholder = '请使用 HTTPS 安全连接登录';
            input.form.querySelectorAll('button[type=submit]').forEach(btn => btn.disabled = true);
            input.form.addEventListener('submit', event => {
                event.preventDefault();
                event.stopImmediatePropagation();
            }, true);
        });
    }
}

function mediaSrc(path) {
    if (typeof path !== 'string') return '';
    if (/^https:\/\//i.test(path)) return path;
    if (/^(images|gifs)\/[\w.-]+(\?v=\d+)?$/.test(path)) return path;
    if (/^\/uploads\/[\w.\u4e00-\u9fff-]+$/.test(path)) return (window.API_BASE || '') + path;
    return '';
}

function escapeHTML(value) {
    const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
    return String(value ?? '').replace(/[&<>"']/g, c => entities[c]);
}
