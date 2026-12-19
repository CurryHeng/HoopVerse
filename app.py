# -*- coding: utf-8 -*-
"""
Flask主应用 - 篮球天赋分析后端
极简轻量化设计，方便二次开发
"""

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import sys
import os
import re
import time
import json
import filecmp
import shutil
import uuid
from datetime import date

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))


def load_local_env():
    """加载项目根目录 .env；不覆盖终端或部署平台已经设置的变量。"""
    env_path = os.path.join(ROOT_DIR, '.env')
    if not os.path.exists(env_path):
        return
    with open(env_path, 'r', encoding='utf-8') as env_file:
        for raw_line in env_file:
            line = raw_line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, value = line.split('=', 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key:
                os.environ.setdefault(key, value)


load_local_env()

import backend.database as db
from backend.database import (
    init_db,
    save_user_profile,
    save_talent_score,
    get_rankings,
    get_lineup,
    get_user_history,
    get_all_users,
    get_user_detail,
    create_user,
    verify_user,
    get_user_by_id,
    get_token_serializer,
    is_first_admin,
    get_all_users_admin,
    set_user_admin,
    delete_user_by_id,
    get_all_analyzes,
    delete_analyze_by_id,
    save_image_upload,
    get_player_images,
    get_all_uploads,
    delete_upload_by_id,
    mark_image_upload_approved,
    save_game_photo,
    get_game_photos,
    save_player_submission,
    get_all_submissions,
    get_player_submission,
    approve_player_submission,
    reject_player_submission,
    delete_player_submission,
)
from backend.talent_analyzer import analyze_talent
from backend.ai_analyzer import (
    AIAnalyzerError,
    generate_ai_report,
    generate_player_metadata,
    is_ai_configured,
)
from backend.player_visuals import create_player_visuals

app = Flask(__name__)

CORS(app, resources={
    r"/api/*": {
        "origins": "*",
        "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"]
    }
})

# 上传配置
UPLOAD_FOLDER = os.path.join(ROOT_DIR, 'uploads')
ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'gif', 'webp'}
MAX_CONTENT_LENGTH = 5 * 1024 * 1024  # 5MB
app.config['MAX_CONTENT_LENGTH'] = MAX_CONTENT_LENGTH
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


def detect_image_extension(file_storage):
    """按文件头识别常见图片，防止只伪造扩展名的文件进入图库。"""
    header = file_storage.stream.read(16)
    file_storage.stream.seek(0)
    if header.startswith(b'\xff\xd8\xff'):
        return 'jpg'
    if header.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if header.startswith((b'GIF87a', b'GIF89a')):
        return 'gif'
    if header.startswith(b'RIFF') and header[8:12] == b'WEBP':
        return 'webp'
    return None


def get_json_object():
    """读取 JSON 对象；无效 JSON、数组等输入统一按空请求处理。"""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


def parse_number(data, field, label, minimum, maximum, required=False, default=None):
    """解析并校验体测数值，避免字符串、NaN 和不合理数据进入评分逻辑。"""
    value = data.get(field)
    if value in (None, ''):
        if required:
            raise ValueError(f'缺少必填字段: {field}')
        return default
    try:
        value = float(value)
    except (TypeError, ValueError):
        raise ValueError(f'{label}必须是数字') from None
    if not minimum <= value <= maximum:
        raise ValueError(f'{label}必须在 {minimum} 到 {maximum} 之间')
    return value

# WSGI 部署下自动初始化数据库（__main__ 分支只在 python app.py 时执行）
init_db()

@app.route('/')
def index():
    """首页 — 浏览器访问返回前端页面，API 请求返回 API 信息"""
    if request.accept_mimetypes.accept_json and not request.accept_mimetypes.accept_html:
        return jsonify({
            'message': '篮球天赋分析API',
            'version': '1.0.0',
            'endpoints': [
                'POST /api/analyze - 提交数据并分析天赋',
                'GET /api/rankings - 获取排行榜',
                'GET /api/users - 获取所有用户',
                'GET /api/user/<user_id> - 获取用户详情',
                'GET /api/history/<user_id> - 获取用户历史',
                'POST /api/auth/register - 注册',
                'POST /api/auth/login - 登录',
                'GET /api/auth/me - 当前用户信息',
            ]
        })
    return send_from_directory(ROOT_DIR, 'index.html')

@app.route('/<path:filename>')
def static_files(filename):
    """托管前端静态文件（js/css/images/data）"""
    if not re.fullmatch(
        r'(?:index|contribute|image[-_]search)\.html|data/players\.json|'
        r'css/[\w-]+\.css|js/[\w-]+\.js|(?:images|gifs)/[\w-]+\.(?:png|jpe?g|webp|gif|svg)|'
        r'uploads/[\w-]+\.(?:png|jpe?g|webp|gif)', filename, re.IGNORECASE
    ):
        return jsonify({'error': 'not found'}), 404
    filepath = os.path.join(ROOT_DIR, filename)
    if re.fullmatch(r'uploads/game_\d+_[0-9a-f]{32}\.\w+', filename, re.IGNORECASE):
        status = db.game_photo_status('/' + filename)
        if status == 'approved' or (status == 'pending' and not isinstance(require_admin(), tuple)):
            response = send_from_directory(ROOT_DIR, filename)
            response.headers['Cache-Control'] = 'private, no-store'
            return response
        return jsonify({'error': 'not found'}), 404
    if os.path.exists(filepath) and os.path.isfile(filepath):
        return send_from_directory(ROOT_DIR, filename)
    return jsonify({'error': 'not found'}), 404

@app.route('/api/analyze', methods=['POST', 'OPTIONS'])
def analyze():
    """
    核心接口：接收用户数据，分析天赋
    请求数据格式：
    {
        "nickname": "用户昵称",
        "height": 185,          // 身高cm
        "weight": 75,           // 体重kg
        "armSpan": 190,         // 臂展cm（可选）
        "verticalJump": 65,     // 原地弹跳cm（可选）
        "runningJump": 80,      // 助跑弹跳cm（可选）
        "position": "PG",       // 位置（可选）
        "playStyle": ["投射", "突破"]  // 打法风格（可选）
    }
    """
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})

    # 必须登录后才能分析天赋
    auth_user_id = require_auth()
    if not auth_user_id:
        return jsonify({'error': '请先登录后再进行天赋分析'}), 401

    try:
        data = get_json_object()

        if not data:
            return jsonify({'error': '请求数据为空'}), 400

        data['height'] = parse_number(data, 'height', '身高', 100, 260, required=True)
        data['weight'] = parse_number(data, 'weight', '体重', 30, 250, required=True)
        data['armSpan'] = parse_number(data, 'armSpan', '臂展', 100, 300)
        data['verticalJump'] = parse_number(
            data, 'verticalJump', '原地弹跳', 0, 150, default=65
        )
        data['runningJump'] = parse_number(
            data, 'runningJump', '助跑弹跳', 0, 180, default=80
        )
        if data.get('position') not in (None, '', 'PG', 'SG', 'SF', 'PF', 'C'):
            return jsonify({'error': '位置必须是 PG、SG、SF、PF 或 C'}), 400
        if not isinstance(data.get('playStyle', []), (list, str)):
            return jsonify({'error': '打法风格格式无效'}), 400

        data['authUserId'] = auth_user_id
        user_id = save_user_profile(data)
        
        result = analyze_talent(data)

        if data.get('useAI', True):
            if is_ai_configured():
                try:
                    result['aiReport'] = generate_ai_report(data, result)
                    result['aiStatus'] = {
                        'available': True,
                        'message': 'AI 个性化报告生成成功'
                    }
                except AIAnalyzerError as ai_error:
                    app.logger.warning('AI 分析降级: %s', ai_error)
                    result['aiReport'] = None
                    result['aiStatus'] = {
                        'available': False,
                        'message': str(ai_error)
                    }
            else:
                result['aiReport'] = None
                result['aiStatus'] = {
                    'available': False,
                    'message': 'AI 服务尚未配置'
                }
        else:
            result['aiReport'] = None
            result['aiStatus'] = {
                'available': False,
                'message': '本次未启用 AI 解读'
            }

        # AI 报告与专属模板一并保存，排行榜详情中可以再次查看。
        save_talent_score(user_id, result)
        
        return jsonify({
            'success': True,
            'userId': user_id,
            'result': result
        })
        
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except Exception:
        app.logger.exception('天赋分析失败')
        return jsonify({'error': '服务器内部错误'}), 500

@app.route('/api/rankings', methods=['GET'])
def rankings():
    """
    获取天赋排行榜
    参数: limit - 返回条数，默认10
    """
    try:
        limit = max(1, min(request.args.get('limit', 10, type=int) or 10, 100))
        data = get_rankings(limit)
        return jsonify({
            'success': True,
            'data': data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/rankings/lineup', methods=['GET'])
def rankings_lineup():
    """获取每个位置评分最高的用户组成阵容"""
    try:
        data = get_lineup()
        return jsonify({
            'success': True,
            'data': data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/users', methods=['GET'])
def users():
    """获取所有用户列表（用于双人对比选择）"""
    try:
        data = get_all_users()
        return jsonify({
            'success': True,
            'data': data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/history/<int:user_id>', methods=['GET'])
def history(user_id):
    """获取用户历史记录"""
    try:
        data = get_user_history(user_id)
        return jsonify({
            'success': True,
            'data': data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/user/<int:user_id>', methods=['GET'])
def user_detail(user_id):
    """获取用户完整详情（用于排行榜点击查看）"""
    try:
        data = get_user_detail(user_id)
        if data:
            return jsonify({
                'success': True,
                'data': data
            })
        else:
            return jsonify({'error': '用户不存在'}), 404
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/video/upload', methods=['POST', 'OPTIONS'])
def video_upload():
    """
    预留接口：视频上传
    TODO: 后续可接入AI视觉识别
    """
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})
    
    return jsonify({
        'success': False,
        'message': '视频上传功能开发中，敬请期待！',
        'hint': '此接口预留用于AI动作识别'
    })

@app.route('/api/images/upload', methods=['POST', 'OPTIONS'])
def image_upload():
    """
    上传球员图片
    multipart/form-data:
        file - 图片文件
        playerName - 球员名
        playerId - 球员ID
        imageType - profile 或 action
    """
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})

    user_id = require_auth()
    if not user_id:
        return jsonify({'error': '请先登录'}), 401

    try:
        if 'file' not in request.files:
            return jsonify({'error': '请选择文件'}), 400

        file = request.files['file']
        player_name = (request.form.get('playerName') or '').strip()
        player_id = request.form.get('playerId', type=int)
        image_type = request.form.get('imageType', 'profile')

        if not player_name:
            return jsonify({'error': '请指定球员名称'}), 400

        if image_type not in ('profile', 'action'):
            return jsonify({'error': '图片类型必须是 profile 或 action'}), 400

        if not file.filename:
            return jsonify({'error': '请选择文件'}), 400

        if not allowed_file(file.filename):
            return jsonify({'error': '不支持的文件格式，仅支持 jpg/png/gif/webp'}), 400

        # 同时检查真实文件头，避免伪造扩展名。
        ext = detect_image_extension(file)
        if not ext:
            return jsonify({'error': '文件不是有效的 jpg/png/gif/webp 图片'}), 400

        # 生成不会碰撞的安全文件名
        safe_name = re.sub(r'[^\w一-鿿\-]', '_', player_name.lower().replace(' ', '_'))
        filename = f"{safe_name}_{image_type}_{uuid.uuid4().hex}.{ext}"
        filepath = os.path.join(UPLOAD_FOLDER, filename)
        file.save(filepath)

        # 记录到数据库
        file_url = f"/uploads/{filename}"
        save_image_upload(player_name, player_id, image_type, file_url, file.filename, user_id)

        return jsonify({
            'success': True,
            'message': '上传成功',
            'url': file_url,
            'filename': filename
        })

    except Exception as e:
        return jsonify({'error': f'上传失败: {str(e)}'}), 500


@app.route('/api/images/<player_name>', methods=['GET'])
def get_images(player_name):
    """查询某个球员的所有已上传图片"""
    try:
        images = get_player_images(player_name)
        return jsonify({
            'success': True,
            'images': images,
            'count': len(images)
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/gallery', methods=['GET'])
def gallery_list():
    """公开浏览球友们上传的球局回忆。"""
    try:
        limit = max(1, min(request.args.get('limit', 60, type=int) or 60, 100))
        return jsonify({'success': True, 'photos': get_game_photos(limit)})
    except Exception:
        app.logger.exception('加载回忆图库失败')
        return jsonify({'error': '图库加载失败'}), 500


@app.route('/api/gallery', methods=['POST', 'OPTIONS'])
def gallery_upload():
    """登录用户上传一张球局照片及日期、地点和纪念文字。"""
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})

    user_id = require_auth()
    if not user_id:
        return jsonify({'error': '请先登录后再上传照片'}), 401

    file = request.files.get('file')
    title = (request.form.get('title') or '').strip()
    game_date = (request.form.get('gameDate') or '').strip()
    location = (request.form.get('location') or '').strip()
    description = (request.form.get('description') or '').strip()

    if not file or not file.filename:
        return jsonify({'error': '请选择照片'}), 400
    if not title:
        return jsonify({'error': '请填写这次球局的标题'}), 400
    if len(title) > 60 or len(location) > 80 or len(description) > 500:
        return jsonify({'error': '标题、地点或纪念文字过长'}), 400
    if game_date:
        try:
            parsed_date = date.fromisoformat(game_date)
            if parsed_date > date.today():
                return jsonify({'error': '打球日期不能晚于今天'}), 400
        except ValueError:
            return jsonify({'error': '打球日期格式无效'}), 400

    extension = detect_image_extension(file)
    if not extension:
        return jsonify({'error': '文件不是有效的 JPG、PNG、GIF 或 WebP 图片'}), 400

    filename = f"game_{user_id}_{uuid.uuid4().hex}.{extension}"
    filepath = os.path.join(UPLOAD_FOLDER, filename)
    try:
        file.save(filepath)
        photo_id = save_game_photo(
            title, game_date, location, description,
            f"/uploads/{filename}", file.filename, user_id
        )
        return jsonify({
            'success': True,
            'message': '照片已提交，等待管理员审核',
            'status': 'pending',
            'photoId': photo_id,
        }), 201
    except Exception:
        if os.path.exists(filepath):
            os.remove(filepath)
        app.logger.exception('上传回忆照片失败')
        return jsonify({'error': '照片保存失败'}), 500


@app.get('/api/admin/gallery')
def admin_gallery():
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    return jsonify(success=True, photos=get_game_photos(100, 'pending'))


@app.post('/api/admin/gallery/<int:photo_id>/<action>')
def admin_review_photo(photo_id, action):
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    if action not in ('approve', 'reject'):
        return jsonify(error='无效操作'), 400
    path = db.review_game_photo(photo_id, 'approved' if action == 'approve' else 'rejected')
    if not path:
        return jsonify(error='照片不存在或已经审核'), 409
    if action == 'reject' and re.fullmatch(r'/uploads/game_[\w-]+\.\w+', path):
        try:
            os.remove(os.path.join(UPLOAD_FOLDER, os.path.basename(path)))
        except FileNotFoundError:
            pass
        except OSError:
            return jsonify(success=True, warning='已拒绝，原图清理失败')
    return jsonify(success=True)


@app.route('/api/duel/compare', methods=['POST', 'OPTIONS'])
def duel_compare():
    """
    预留接口：双人动作对比
    请求数据格式:
    {
        "user1Id": 1,
        "user2Id": 2
    }
    TODO: 后续可开发对比分析功能
    """
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})
    
    try:
        data = get_json_object() or {}
        
        return jsonify({
            'success': False,
            'message': '双人对比功能开发中，敬请期待！',
            'hint': '此接口预留用于双人天赋对比',
            'receivedData': data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/config/templates', methods=['GET'])
def get_templates():
    """获取球星模板列表（方便前端展示）"""
    from backend.config.matching_rules import STAR_TEMPLATES_ACTIVE, STAR_TEMPLATES_FUN

    active = [{'name': t['name'], 'nickname': t['nickname'], 'position': t['position']}
              for t in STAR_TEMPLATES_ACTIVE]
    fun = [{'name': t['name'], 'nickname': t['nickname']}
           for t in STAR_TEMPLATES_FUN]

    return jsonify({
        'success': True,
        'active': active,
        'fun': fun
    })

def load_players():
    players_path = os.path.join(ROOT_DIR, 'data', 'players.json')
    if os.path.exists(players_path):
        with open(players_path, 'r', encoding='utf-8') as f:
            return json.load(f)


@app.route('/api/players', methods=['GET'])
def api_players():
    """返回球星数据（与 approve 操作同源，确保数据一致）"""
    players = load_players()
    if players is not None:
        # 文件内容被管理员替换后路径可能不变，追加 mtime 让手机和电脑立即刷新缓存。
        for player in players:
            for field in ('profileImage', 'actionGif'):
                asset_path = (player.get(field) or '').split('?', 1)[0]
                if not asset_path or asset_path.startswith(('http://', 'https://')):
                    continue
                full_path = os.path.join(ROOT_DIR, asset_path.replace('/', os.sep))
                if os.path.isfile(full_path):
                    player[field] = f"{asset_path}?v={os.stat(full_path).st_mtime_ns}"
        return jsonify({'success': True, 'data': players})
    return jsonify({'error': '数据文件不存在'}), 404


def profile_path(player_id, upload_id, ext):
    return f"images/profile_{player_id}_{upload_id}.{ext}"


@app.get('/api/players/<int:player_id>/photos')
def player_photos(player_id):
    player = next((p for p in load_players() or [] if p['id'] == player_id), None)
    if not player:
        return jsonify(error='找不到球员'), 404
    cover = (player.get('profileImage') or '').split('?', 1)[0]
    photos = [cover] if cover and not cover.endswith('.svg') else []
    cover_file = os.path.join(ROOT_DIR, cover)
    for upload in db.approved_profile_uploads(player_id):
        original = upload['file_path']
        path = profile_path(player_id, upload['id'], original.rsplit('.', 1)[-1])
        if not os.path.isfile(os.path.join(ROOT_DIR, path)):
            # 旧版共用一个头像文件，历史照片仍可从审核通过的原图读取。
            source = os.path.join(ROOT_DIR, original.lstrip('/'))
            if not os.path.isfile(source):
                continue
            if os.path.isfile(cover_file) and filecmp.cmp(cover_file, source, shallow=False):
                continue
            path = original
        if path != cover:
            photos.append(path)
    return jsonify(success=True, photos=photos)

# ── 认证接口 ──────────────────────────────────────────

from itsdangerous import BadSignature, SignatureExpired

def require_auth():
    """从请求头解析认证用户，返回 user_id 或 None"""
    auth = request.headers.get('Authorization', '')
    if not auth.startswith('Bearer '):
        return None
    token = auth[7:]
    try:
        data = get_token_serializer().loads(token, max_age=86400 * 7)  # 7 天有效期
        return data['user_id']
    except (BadSignature, SignatureExpired):
        return None

@app.route('/api/auth/register', methods=['POST', 'OPTIONS'])
def auth_register():
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})
    try:
        data = get_json_object() or {}
        username = (data.get('username') or '').strip()
        password = (data.get('password') or '').strip()
        email = (data.get('email') or '').strip()
        if not username or len(username) < 2:
            return jsonify({'error': '用户名至少2个字符'}), 400
        if not password or len(password) < 4:
            return jsonify({'error': '密码至少4个字符'}), 400
        user_id, err = create_user(username, email, password)
        if err:
            return jsonify({'error': err}), 409
        return jsonify({'success': True, 'userId': user_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/auth/login', methods=['POST', 'OPTIONS'])
def auth_login():
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})
    try:
        data = get_json_object() or {}
        username = (data.get('username') or '').strip()
        password = (data.get('password') or '').strip()
        if not username or not password:
            return jsonify({'error': '请输入用户名和密码'}), 400
        user, token = verify_user(username, password)
        if not user:
            return jsonify({'error': token}), 401
        return jsonify({
            'success': True,
            'token': token,
            'user': {
                'id': user['id'],
                'username': user['username'],
                'email': user.get('email', ''),
                'isAdmin': bool(user.get('is_admin', 0))
            }
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/auth/me', methods=['GET'])
def auth_me():
    user_id = require_auth()
    if not user_id:
        return jsonify({'error': '未登录或登录已过期'}), 401
    user = get_user_by_id(user_id)
    if not user:
        return jsonify({'error': '用户不存在'}), 404
    return jsonify({
        'success': True,
        'user': {
            'id': user['id'],
            'username': user['username'],
            'email': user.get('email', ''),
            'isAdmin': bool(user.get('is_admin', 0)),
            'createdAt': user.get('created_at', '')
        }
    })

# ── 管理员接口 ──────────────────────────────────────

def require_admin():
    """要求管理员权限，返回 user 或中断请求"""
    user_id = require_auth()
    if not user_id:
        return jsonify({'error': '未登录'}), 401
    user = get_user_by_id(user_id)
    if not user or not user.get('is_admin'):
        return jsonify({'error': '需要管理员权限'}), 403
    return user

@app.route('/api/admin/setup', methods=['POST'])
def admin_setup():
    """首次部署时设置第一个管理员（仅当尚无管理员时可调用）"""
    if not is_first_admin():
        return jsonify({'error': '管理员已存在'}), 403
    try:
        data = request.get_json()
        username = (data.get('username') or '').strip()
        password = (data.get('password') or '').strip()
        if not username or not password:
            return jsonify({'error': '请输入用户名和密码'}), 400
        user_id, err = create_user(username, '', password)
        if err:
            return jsonify({'error': err}), 409
        set_user_admin(user_id, True)
        return jsonify({'success': True, 'message': '管理员创建成功', 'userId': user_id})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/users', methods=['GET'])
def admin_users():
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    users = get_all_users_admin()
    return jsonify({'success': True, 'users': users})

@app.route('/api/admin/user/<int:user_id>/set-admin', methods=['POST'])
def admin_set_admin(user_id):
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    data = get_json_object() or {}
    set_user_admin(user_id, data.get('isAdmin', True))
    return jsonify({'success': True})

@app.route('/api/admin/user/<int:user_id>', methods=['DELETE'])
def admin_delete_user(user_id):
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    delete_user_by_id(user_id)
    return jsonify({'success': True})

@app.route('/api/admin/analyzes', methods=['GET'])
def admin_analyzes():
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    analyzes = get_all_analyzes()
    return jsonify({'success': True, 'analyzes': analyzes})

@app.route('/api/admin/uploads', methods=['GET'])
def admin_uploads():
    """管理员查看所有上传图片"""
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    uploads = get_all_uploads()
    return jsonify({'success': True, 'uploads': uploads})

@app.route('/api/admin/uploads/<int:upload_id>', methods=['DELETE'])
def admin_delete_upload(upload_id):
    """管理员删除上传图片"""
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    file_path = delete_upload_by_id(upload_id)
    # 删除物理文件
    if file_path:
        full_path = os.path.join(ROOT_DIR, file_path.lstrip('/'))
        if os.path.exists(full_path):
            os.remove(full_path)
    return jsonify({'success': True})

@app.route('/api/admin/uploads/<int:upload_id>/approve', methods=['POST'])
def admin_approve_upload(upload_id):
    """管理员采用上传图片：复制到 images/ 或 gifs/ 并更新 players.json"""
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    try:
        conn = db.get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM image_uploads WHERE id = ?", (upload_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return jsonify({'error': '记录不存在'}), 404

        upload = dict(row)
        if upload.get('status') == 'approved':
            return jsonify({'error': '该图片已经采用'}), 409
        src_path = os.path.join(ROOT_DIR, upload['file_path'].lstrip('/'))
        if not os.path.exists(src_path):
            return jsonify({'error': '文件不存在'}), 404

        # 确定目标目录和文件名
        ext = upload['file_path'].rsplit('.', 1)[1].lower()
        if upload['image_type'] == 'profile':
            relative_path = profile_path(upload['player_id'], upload_id, ext)
        else:
            player_slug = upload['player_name'].lower().replace(' ', '_')
            player_slug = re.sub(r'[^\w\-]', '_', player_slug)
            relative_path = f"gifs/{player_slug}_action.{ext}"

        dest_path = os.path.join(ROOT_DIR, relative_path)
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)
        shutil.copy2(src_path, dest_path)

        # 更新 players.json
        players_path = os.path.join(ROOT_DIR, 'data', 'players.json')
        player_found = False
        if os.path.exists(players_path):
            with open(players_path, 'r', encoding='utf-8') as f:
                players = json.load(f)
            for p in players:
                if str(p.get('id')) == str(upload.get('player_id')):
                    if upload['image_type'] == 'profile':
                        p['profileImage'] = relative_path
                    else:
                        p['actionGif'] = relative_path
                    player_found = True
                    break
            if not player_found:
                if os.path.exists(dest_path):
                    os.remove(dest_path)
                return jsonify({'error': '找不到对应球员，无法更新资料库'}), 404
            with open(players_path, 'w', encoding='utf-8') as f:
                json.dump(players, f, indent=2, ensure_ascii=False)

        mark_image_upload_approved(upload_id)
        return jsonify({
            'success': True,
            'message': '已采用并更新球员数据',
            'path': relative_path
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/admin/analyze/<int:analyze_id>', methods=['DELETE'])
def admin_delete_analyze(analyze_id):
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    delete_analyze_by_id(analyze_id)
    return jsonify({'success': True})

# ── 球员提交 ──────────────────────────────────────────

@app.route('/api/players/submit', methods=['POST', 'OPTIONS'])
def player_submit():
    """登录用户提交新球员信息"""
    if request.method == 'OPTIONS':
        return jsonify({'status': 'ok'})
    user_id = require_auth()
    if not user_id:
        return jsonify({'error': '请先登录'}), 401
    try:
        data = get_json_object()
        if not data or not data.get('name'):
            return jsonify({'error': '请填写球员名称'}), 400
        limits = {
            'name': 80, 'nameCn': 40, 'nickname': 60, 'team': 80,
            'teamAbbr': 12, 'position': 20, 'height': 30, 'weight': 30,
            'honors': 500, 'actionDescription': 500,
        }
        for field, limit in limits.items():
            value = str(data.get(field) or '').strip()
            if len(value) > limit:
                return jsonify({'error': f'{field} 内容过长'}), 400
            data[field] = value
        sub_id = save_player_submission(data, user_id)
        return jsonify({'success': True, 'submissionId': sub_id, 'message': '提交成功，等待管理员审核'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/player-submissions', methods=['GET'])
def admin_player_submissions():
    """管理员查看所有球员提交"""
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    subs = get_all_submissions()
    return jsonify({'success': True, 'submissions': subs})

@app.route('/api/admin/player-submissions/<int:sub_id>/approve', methods=['POST'])
def admin_approve_player(sub_id):
    """管理员审核通过：AI 补全资料、生成占位视觉并写入 players.json。"""
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    try:
        sub = get_player_submission(sub_id)
        if not sub:
            return jsonify({'error': '记录不存在'}), 404
        if sub.get('status') == 'approved':
            return jsonify({'error': '该球星已经通过审核'}), 409
        if not is_ai_configured():
            return jsonify({'error': 'AI 服务尚未配置，暂时无法自动完善球星资料'}), 503

        players_path = os.path.join(ROOT_DIR, 'data', 'players.json')
        with open(players_path, 'r', encoding='utf-8') as f:
            players = json.load(f)

        if any(
            str(player.get('name', '')).strip().casefold() == str(sub['name']).strip().casefold()
            for player in players
        ):
            return jsonify({'error': '资料库中已存在同名球星'}), 409

        try:
            ai_metadata = generate_player_metadata(sub)
        except AIAnalyzerError as ai_error:
            app.logger.warning('新球星 AI 补全失败: %s', ai_error)
            return jsonify({'error': f'AI 完善失败：{ai_error}，请稍后重试'}), 503

        def submitted_or_ai(submitted_key, ai_key):
            return (sub.get(submitted_key) or ai_metadata.get(ai_key) or '').strip()

        max_id = max(p['id'] for p in players) if players else 0
        player_slug = re.sub(
            r'[^\w\-]', '_', str(sub['name']).lower().replace(' ', '_')
        ).strip('_') or f'player_{max_id + 1}'
        profile_image, action_image = create_player_visuals(
            sub['name'], player_slug, ai_metadata.get('visualTheme', {}), ROOT_DIR
        )
        new_player = {
            'id': max_id + 1,
            'name': sub['name'],
            'nameCn': submitted_or_ai('name_cn', 'nameCn'),
            'nickname': submitted_or_ai('nickname', 'nickname'),
            'team': submitted_or_ai('team', 'team'),
            'teamAbbr': submitted_or_ai('team_abbr', 'teamAbbr'),
            'position': submitted_or_ai('position', 'position'),
            'height': submitted_or_ai('height', 'height'),
            'weight': submitted_or_ai('weight', 'weight'),
            'honors': submitted_or_ai('honors', 'honors'),
            'actionDescription': submitted_or_ai('action_description', 'actionDescription'),
            'profileSummary': ai_metadata.get('profileSummary', ''),
            'profileImage': profile_image,
            'actionGif': action_image,
            'visualSource': 'ai-placeholder',
        }
        players.append(new_player)

        with open(players_path, 'w', encoding='utf-8') as f:
            json.dump(players, f, indent=2, ensure_ascii=False)

        approve_player_submission(sub_id)
        return jsonify({
            'success': True,
            'message': f'已添加球员 {sub["name"]}，AI 资料和临时视觉已同步',
            'player': new_player
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/player-submissions/<int:sub_id>/reject', methods=['POST'])
def admin_reject_player(sub_id):
    """管理员拒绝"""
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    reject_player_submission(sub_id)
    return jsonify({'success': True})

@app.route('/api/admin/player-submissions/<int:sub_id>', methods=['DELETE'])
def admin_delete_submission(sub_id):
    resp = require_admin()
    if isinstance(resp, tuple):
        return resp
    delete_player_submission(sub_id)
    return jsonify({'success': True})

if __name__ == '__main__':
    print("=" * 50)
    print("篮球天赋分析后端启动")
    print("=" * 50)

    init_db()

    print("\n服务器地址: http://127.0.0.1:5000")
    print("API文档: http://127.0.0.1:5000/")
    print("\n按 Ctrl+C 停止服务器")
    print("=" * 50)

    app.run(host='0.0.0.0', port=5000, debug=True)
