/**
 * 图片与新球星贡献：仅通过本站后端提交，统一进入管理员审核。
 */

class ContributionManager {
    constructor() {
        this.players = [];
        this.selectedFile = null;
        this.previewUrl = null;
        this.init();
    }

    async init() {
        await this.loadPlayers();
        this.bindImageUpload();
        this.bindPlayerContribution();
    }

    async loadPlayers() {
        const select = document.getElementById('player-select-upload');
        try {
            const response = await fetch(`${API_BASE}/api/players`);
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || '加载失败');
            this.players = result.data;
            select.replaceChildren(new Option('-- 请选择 --', ''));
            this.players.forEach(player => {
                select.appendChild(new Option(
                    `${player.name}${player.teamAbbr ? ` (${player.teamAbbr})` : ''}`,
                    String(player.id)
                ));
            });
        } catch (error) {
            select.replaceChildren(new Option('球星列表加载失败', ''));
            this.setStatus('upload-status', error.message || '球星列表加载失败', 'error');
        }
    }

    setStatus(elementId, message, type) {
        const element = document.getElementById(elementId);
        element.textContent = message;
        element.className = `upload-status ${type}`;
    }

    requireLogin() {
        const token = localStorage.getItem('basketball_auth_token');
        if (token) return token;
        if (typeof openAuth === 'function') openAuth();
        else alert('请先登录后再提交');
        return null;
    }

    bindImageUpload() {
        const dropZone = document.getElementById('drop-zone');
        const fileInput = document.getElementById('file-input');
        const cameraInput = document.getElementById('camera-input');

        dropZone.addEventListener('click', () => fileInput.click());
        document.getElementById('choose-file-btn').addEventListener('click', () => fileInput.click());
        document.getElementById('camera-btn').addEventListener('click', () => cameraInput.click());

        ['dragenter', 'dragover'].forEach(eventName => {
            dropZone.addEventListener(eventName, event => {
                event.preventDefault();
                dropZone.classList.add('dragover');
            });
        });
        ['dragleave', 'drop'].forEach(eventName => {
            dropZone.addEventListener(eventName, event => {
                event.preventDefault();
                dropZone.classList.remove('dragover');
            });
        });
        dropZone.addEventListener('drop', event => {
            if (event.dataTransfer.files[0]) this.handleFile(event.dataTransfer.files[0]);
        });
        fileInput.addEventListener('change', () => {
            if (fileInput.files[0]) this.handleFile(fileInput.files[0]);
        });
        cameraInput.addEventListener('change', () => {
            if (cameraInput.files[0]) this.handleFile(cameraInput.files[0]);
        });

        document.getElementById('remove-file').addEventListener('click', () => this.clearFile());
        document.getElementById('upload-btn').addEventListener('click', () => this.uploadImage());
    }

    handleFile(file) {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        if (!allowedTypes.includes(file.type)) {
            this.setStatus('upload-status', '仅支持 JPG、PNG、GIF、WebP 图片', 'error');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            this.setStatus('upload-status', '图片不能超过 5MB', 'error');
            return;
        }

        this.clearFile();
        this.selectedFile = file;
        this.previewUrl = URL.createObjectURL(file);
        document.getElementById('file-preview-img').src = this.previewUrl;
        document.getElementById('file-preview').classList.add('active');
        document.getElementById('upload-btn').disabled = false;
        this.setStatus(
            'upload-status',
            `已选择 ${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`,
            'ready'
        );
    }

    clearFile() {
        if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
        this.previewUrl = null;
        this.selectedFile = null;
        document.getElementById('file-input').value = '';
        document.getElementById('camera-input').value = '';
        document.getElementById('file-preview').classList.remove('active');
        document.getElementById('file-preview-img').removeAttribute('src');
        document.getElementById('upload-btn').disabled = true;
    }

    async uploadImage() {
        const token = this.requireLogin();
        if (!token) return;

        const playerId = Number(document.getElementById('player-select-upload').value);
        const player = this.players.find(item => Number(item.id) === playerId);
        if (!player || !this.selectedFile) {
            this.setStatus('upload-status', '请先选择球星和本地图片', 'error');
            return;
        }

        const button = document.getElementById('upload-btn');
        const formData = new FormData();
        formData.append('file', this.selectedFile);
        formData.append('playerName', player.name);
        formData.append('playerId', String(player.id));
        formData.append('imageType', document.getElementById('image-type-upload').value);

        button.disabled = true;
        button.textContent = '正在提交……';
        try {
            const response = await fetch(`${API_BASE}/api/images/upload`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: formData
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || '上传失败');
            this.clearFile();
            this.setStatus('upload-status', '提交成功，管理员审核采用后会自动更新球星资料库。', 'success');
        } catch (error) {
            this.setStatus('upload-status', error.message || '上传失败，请稍后重试', 'error');
        } finally {
            button.textContent = '提交审核';
            button.disabled = !this.selectedFile;
        }
    }

    bindPlayerContribution() {
        const form = document.getElementById('player-contribution-form');
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const token = this.requireLogin();
            if (!token) return;

            const button = document.getElementById('player-submit-btn');
            const formData = new FormData(form);
            const payload = Object.fromEntries(formData.entries());

            button.disabled = true;
            button.textContent = '正在提交……';
            try {
                const response = await fetch(`${API_BASE}/api/players/submit`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });
                const result = await response.json();
                if (!response.ok || !result.success) throw new Error(result.error || '提交失败');
                form.reset();
                this.setStatus(
                    'player-submit-status',
                    '球星已提交审核。管理员通过时，AI 会补全资料并生成临时视觉素材。',
                    'success'
                );
            } catch (error) {
                this.setStatus('player-submit-status', error.message || '提交失败，请稍后重试', 'error');
            } finally {
                button.disabled = false;
                button.textContent = '提交球星审核';
            }
        });
    }
}

document.addEventListener('DOMContentLoaded', () => new ContributionManager());
