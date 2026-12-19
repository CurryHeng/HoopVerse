import json
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import app as app_module
import backend.database as database
from backend.ai_analyzer import generate_ai_report


class ApiTestCase(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.test_root = Path(self.temp_dir.name)
        self.original_root = app_module.ROOT_DIR
        app_module.ROOT_DIR = str(self.test_root)
        database.DB_PATH = self.test_root / "basketball.db"
        app_module.UPLOAD_FOLDER = str(self.test_root / "uploads")
        for directory in ("uploads", "images", "gifs", "data"):
            (self.test_root / directory).mkdir()
        (self.test_root / "data" / "players.json").write_text(
            json.dumps([{
                "id": 1,
                "name": "Test Player",
                "teamAbbr": "TST",
                "profileImage": "",
                "actionGif": "",
            }]),
            encoding="utf-8",
        )
        database.init_db()
        app_module.app.config.update(TESTING=True)
        self.client = app_module.app.test_client()

        user_id, error = database.create_user("tester", "", "password123")
        self.assertIsNone(error)
        token = database.get_token_serializer().dumps({"user_id": user_id})
        self.user_id = user_id
        self.headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }

    def tearDown(self):
        app_module.ROOT_DIR = self.original_root
        self.temp_dir.cleanup()

    def test_analyze_links_profile_to_authenticated_account(self):
        response = self.client.post(
            "/api/analyze",
            headers=self.headers,
            data=json.dumps({
                "nickname": "测试球员",
                "height": 185,
                "weight": 78,
                "position": "SG",
                "playStyle": ["投射"],
                "useAI": False,
            }),
        )
        self.assertEqual(response.status_code, 200)
        result = response.get_json()["result"]
        self.assertIsNone(result["aiReport"])
        self.assertFalse(result["aiStatus"]["available"])

        connection = database.get_db()
        profile = connection.execute(
            "SELECT auth_user_id FROM user_profiles"
        ).fetchone()
        connection.close()
        self.assertEqual(profile["auth_user_id"], self.user_id)
        self.assertEqual(database.get_all_users_admin()[0]["analyze_count"], 1)

    def test_analyze_rejects_invalid_measurements(self):
        response = self.client.post(
            "/api/analyze",
            headers=self.headers,
            data=json.dumps({"height": "very tall", "weight": 78}),
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("身高必须是数字", response.get_json()["error"])

    def test_analyze_persists_ai_generated_template(self):
        ai_report = {
            "summary": "测试摘要",
            "strengths": ["投射"],
            "improvements": ["防守"],
            "trainingPlan": [],
            "encouragement": "继续努力",
            "model": "test-model",
            "generatedTemplate": {
                "name": "空间穿梭者",
                "nickname": "橙色引擎",
                "position": "双能卫",
                "description": "以投射牵制空间。",
            },
        }
        with patch.object(app_module, "is_ai_configured", return_value=True), \
             patch.object(app_module, "generate_ai_report", return_value=ai_report):
            response = self.client.post(
                "/api/analyze",
                headers=self.headers,
                data=json.dumps({
                    "nickname": "AI模板测试",
                    "height": 185,
                    "weight": 78,
                    "position": "SG",
                    "playStyle": ["投射"],
                    "useAI": True,
                }),
            )
        self.assertEqual(response.status_code, 200)
        profile_id = response.get_json()["userId"]

        detail = self.client.get(f"/api/user/{profile_id}").get_json()["data"]
        template = detail["talent"]["aiReport"]["generatedTemplate"]
        self.assertEqual(template["name"], "空间穿梭者")

    def test_rankings_limit_is_bounded(self):
        response = self.client.get("/api/rankings?limit=-5")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["data"], [])

    def test_gallery_upload_requires_login(self):
        response = self.client.post(
            "/api/gallery",
            data={
                "title": "周末球局",
                "file": (io.BytesIO(b"\x89PNG\r\n\x1a\nphoto"), "game.png"),
            },
        )
        self.assertEqual(response.status_code, 401)

    def test_static_route_does_not_expose_review_database_or_credentials(self):
        for path in [".env", "data/basketball.db"]:
            (self.test_root / path).write_text("private", encoding="utf-8")
            with self.client.get("/" + path) as response:
                self.assertEqual(response.status_code, 404)

    def test_gallery_upload_and_list(self):
        response = self.client.post(
            "/api/gallery",
            headers={"Authorization": self.headers["Authorization"]},
            data={
                "title": "周末球局",
                "gameDate": "2026-07-26",
                "location": "社区篮球场",
                "description": "最后一球绝杀。",
                "file": (io.BytesIO(b"\x89PNG\r\n\x1a\nphoto"), "game.png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 201)
        photo_id = response.get_json()["photoId"]
        self.assertEqual(self.client.get("/api/gallery").get_json()["photos"], [])
        review = f"/api/admin/gallery/{photo_id}/approve"
        self.assertEqual(self.client.post(review, headers=self.headers).status_code, 403)
        database.set_user_admin(self.user_id, True)
        pending = self.client.get("/api/admin/gallery", headers=self.headers).get_json()["photos"]
        self.assertEqual(pending[0]["title"], "周末球局")
        self.assertEqual(self.client.get(pending[0]["file_path"]).status_code, 404)
        with self.client.get(pending[0]["file_path"], headers=self.headers) as preview:
            self.assertEqual(preview.status_code, 200)
        self.assertEqual(self.client.post(review, headers=self.headers).status_code, 200)
        self.assertEqual(self.client.post(review, headers=self.headers).status_code, 409)
        response = self.client.get("/api/gallery")
        self.assertEqual(response.status_code, 200)
        photos = response.get_json()["photos"]
        self.assertEqual(len(photos), 1)
        self.assertEqual(photos[0]["title"], "周末球局")
        self.assertEqual(photos[0]["uploaded_by_name"], "tester")
        with self.client.get(photos[0]["file_path"]) as public:
            self.assertEqual(public.status_code, 200)

    def test_gallery_rejection_never_becomes_public(self):
        database.set_user_admin(self.user_id, True)
        database.save_game_photo("test", "", "", "", "/uploads/game_test.png", "", self.user_id)
        result = self.client.post("/api/admin/gallery/1/reject", headers=self.headers)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.client.get("/api/gallery").get_json()["photos"], [])
        self.assertEqual(self.client.get("/api/admin/gallery", headers=self.headers).get_json()["photos"], [])
        self.assertEqual(self.client.post("/api/admin/gallery/1/approve", headers=self.headers).status_code, 409)

    def test_admin_approved_image_updates_player_and_cache_version(self):
        database.set_user_admin(self.user_id, True)
        response = self.client.post(
            "/api/images/upload",
            headers={"Authorization": self.headers["Authorization"]},
            data={
                "playerName": "Test Player",
                "playerId": "1",
                "imageType": "profile",
                "file": (io.BytesIO(b"\x89PNG\r\n\x1a\nphoto"), "profile.png"),
            },
            content_type="multipart/form-data",
        )
        self.assertEqual(response.status_code, 200)
        upload_id = database.get_all_uploads()[0]["id"]

        response = self.client.post(
            f"/api/admin/uploads/{upload_id}/approve",
            headers={"Authorization": self.headers["Authorization"]},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(database.get_all_uploads()[0]["status"], "approved")

        players = self.client.get("/api/players").get_json()["data"]
        self.assertTrue(players[0]["profileImage"].startswith(response.get_json()["path"] + "?v="))

    def test_player_album_keeps_approved_profiles_and_excludes_other_uploads(self):
        database.set_user_admin(self.user_id, True)

        def upload(name, player=1, kind="profile", approve=True):
            path = f"/uploads/{name}.png"
            (self.test_root / path.lstrip("/")).write_bytes(name.encode())
            upload_id = database.save_image_upload("Test Player", player, kind, path, name, self.user_id)
            if approve:
                result = self.client.post(f"/api/admin/uploads/{upload_id}/approve", headers=self.headers)
                self.assertEqual(result.status_code, 200)
                return result.get_json()["path"]
            return upload_id

        legacy = upload("legacy", approve=False)
        database.mark_image_upload_approved(legacy)
        first = upload("first")
        latest = upload("latest")
        upload("pending", approve=False)
        upload("action", kind="action")
        other = upload("other", player=2, approve=False)
        database.mark_image_upload_approved(other)

        cover = self.client.get("/api/players").get_json()["data"][0]["profileImage"]
        self.assertEqual(cover.split("?")[0], latest)
        photos = self.client.get("/api/players/1/photos").get_json()["photos"]
        self.assertEqual(photos, [latest, first, "/uploads/legacy.png"])
        self.assertEqual((self.test_root / first).read_bytes(), b"first")
        self.assertEqual((self.test_root / latest).read_bytes(), b"latest")
        self.assertEqual(self.client.get("/api/players/2/photos").status_code, 404)

    def test_admin_approved_player_gets_ai_metadata_and_visuals(self):
        database.set_user_admin(self.user_id, True)
        submission_id = database.save_player_submission(
            {"name": "New Star", "team": "", "position": ""},
            self.user_id,
        )
        metadata = {
            "nameCn": "新星",
            "nickname": "测试之星",
            "team": "Test Team",
            "teamAbbr": "TT",
            "position": "SG",
            "height": "190 cm",
            "weight": "82 kg",
            "honors": "青年赛事表现突出",
            "actionDescription": "擅长急停跳投",
            "profileSummary": "一名投射型后卫。",
            "visualTheme": {
                "primaryColor": "#3366FF",
                "secondaryColor": "#111111",
                "jerseyNumber": "8",
                "pose": "急停跳投",
            },
        }
        with patch.object(app_module, "is_ai_configured", return_value=True), \
             patch.object(app_module, "generate_player_metadata", return_value=metadata):
            response = self.client.post(
                f"/api/admin/player-submissions/{submission_id}/approve",
                headers={"Authorization": self.headers["Authorization"]},
            )

        self.assertEqual(response.status_code, 200)
        player = response.get_json()["player"]
        self.assertEqual(player["nameCn"], "新星")
        self.assertTrue((self.test_root / player["profileImage"]).exists())
        self.assertTrue((self.test_root / player["actionGif"]).exists())
        self.assertEqual(database.get_player_submission(submission_id)["status"], "approved")

    def test_ai_report_uses_compatible_chat_endpoint(self):
        ai_response = {
            "choices": [{
                "message": {
                    "content": json.dumps({
                        "summary": "速度和投射较均衡。",
                        "strengths": ["投射稳定"],
                        "improvements": ["加强防守脚步"],
                        "trainingPlan": [{
                            "title": "横移训练",
                            "frequency": "每周 3 次",
                            "detail": "完成三组折返滑步。",
                        }],
                        "encouragement": "保持训练节奏。",
                        "generatedTemplate": {
                            "name": "空间穿梭者",
                            "nickname": "橙色引擎",
                            "position": "双能卫",
                            "archetype": "以投射牵引突破的后场核心",
                            "playStyle": ["投射", "突破"],
                            "signatureMoves": ["急停跳投"],
                            "description": "通过无球跑动和持球投射制造空间。",
                            "developmentPath": "先稳定防守，再提升组织。",
                        },
                    }, ensure_ascii=False)
                }
            }]
        }
        mocked_response = MagicMock()
        mocked_response.__enter__.return_value.read.return_value = json.dumps(
            ai_response, ensure_ascii=False
        ).encode("utf-8")

        with patch.dict("os.environ", {
            "AI_API_KEY": "test-key",
            "AI_BASE_URL": "http://aigw.dlut.edu.cn",
            "AI_MODEL": "DeepSeek-V3.1-W8A8",
        }), patch("backend.ai_analyzer.urlopen", return_value=mocked_response) as mocked_urlopen:
            report = generate_ai_report(
                {"height": 185, "weight": 78, "position": "SG"},
                {"matchedStar": "Stephen Curry", "scores": {"shooting": 88}, "totalScore": 82},
            )

        request = mocked_urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "http://aigw.dlut.edu.cn/v1/chat/completions")
        self.assertEqual(report["model"], "DeepSeek-V3.1-W8A8")
        self.assertEqual(report["trainingPlan"][0]["title"], "横移训练")
        self.assertEqual(report["generatedTemplate"]["name"], "空间穿梭者")


if __name__ == "__main__":
    unittest.main()
