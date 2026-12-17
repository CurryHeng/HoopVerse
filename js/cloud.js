// Local development still uses Flask. Deployed API calls use the HTTPS gateway.
if (location.hostname === 'basketball.curry.xin') {
    window.API_BASE = 'https://basketball-d2gqfnno6445cd25f-1563337457.ap-shanghai.app.tcloudbase.com';
    if (location.protocol !== 'https:') {
        document.querySelectorAll('input[type=password]').forEach(input => {
            input.disabled = true;
            input.placeholder = '请使用 HTTPS 安全连接登录';
            input.form.querySelectorAll('button[type=submit]').forEach(btn => btn.disabled = true);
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
