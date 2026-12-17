# -*- coding: utf-8 -*-
"""学校大模型网关客户端。

AI 只负责解释既有评分并生成训练建议，不参与基础分数计算。
"""

import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


DEFAULT_BASE_URL = "http://aigw.dlut.edu.cn"
DEFAULT_MODEL = "Qwen3.5-9B"


class AIAnalyzerError(RuntimeError):
    """可安全展示给接口调用方的 AI 服务错误。"""


def is_ai_configured():
    return bool(os.environ.get("AI_API_KEY", "").strip())


def _clean_list(value, limit=4):
    if not isinstance(value, list):
        return []
    return [str(item).strip()[:180] for item in value if str(item).strip()][:limit]


def _normalize_report(report):
    """限制模型输出字段和长度，避免任意内容直接进入前端。"""
    if not isinstance(report, dict):
        raise AIAnalyzerError("AI 返回格式无效")

    plan = []
    for item in report.get("trainingPlan", [])[:4]:
        if not isinstance(item, dict):
            continue
        plan.append({
            "title": str(item.get("title", "")).strip()[:40],
            "frequency": str(item.get("frequency", "")).strip()[:40],
            "detail": str(item.get("detail", "")).strip()[:220],
        })

    template = report.get("generatedTemplate", {})
    if not isinstance(template, dict):
        template = {}
    generated_template = {
        "name": str(template.get("name", "")).strip()[:40],
        "nickname": str(template.get("nickname", "")).strip()[:40],
        "position": str(template.get("position", "")).strip()[:20],
        "archetype": str(template.get("archetype", "")).strip()[:80],
        "playStyle": _clean_list(template.get("playStyle"), limit=5),
        "signatureMoves": _clean_list(template.get("signatureMoves"), limit=4),
        "description": str(template.get("description", "")).strip()[:400],
        "developmentPath": str(template.get("developmentPath", "")).strip()[:300],
    }

    return {
        "summary": str(report.get("summary", "")).strip()[:500],
        "strengths": _clean_list(report.get("strengths")),
        "improvements": _clean_list(report.get("improvements")),
        "trainingPlan": plan,
        "encouragement": str(report.get("encouragement", "")).strip()[:180],
        "generatedTemplate": generated_template,
        "model": os.environ.get("AI_MODEL", DEFAULT_MODEL),
    }


def _extract_json(content):
    content = content.strip()
    if content.startswith("```"):
        content = content.removeprefix("```json").removeprefix("```")
        content = content.removesuffix("```").strip()
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        # 部分推理模型会在 JSON 前附加思考文本，寻找其中第一个完整对象。
        decoder = json.JSONDecoder()
        for index, character in enumerate(content):
            if character != "{":
                continue
            try:
                value, _ = decoder.raw_decode(content[index:])
                if isinstance(value, dict):
                    return value
            except json.JSONDecodeError:
                continue
        raise AIAnalyzerError("AI 返回内容无法解析") from None


def _request_ai_json(messages, max_tokens=1000, temperature=0.45):
    """调用 OpenAI 兼容网关并返回 JSON 对象。"""
    api_key = os.environ.get("AI_API_KEY", "").strip()
    if not api_key:
        raise AIAnalyzerError("AI 服务尚未配置")

    base_url = os.environ.get("AI_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    model = os.environ.get("AI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL
    endpoint = f"{base_url}/v1/chat/completions"
    payload = json.dumps({
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        # Qwen 3 系列默认在 content 中输出思考过程；关闭后得到可解析的纯 JSON。
        "chat_template_kwargs": {"enable_thinking": False},
    }, ensure_ascii=False).encode("utf-8")

    request = Request(
        endpoint,
        data=payload,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        timeout = max(10, min(int(os.environ.get("AI_TIMEOUT", "60")), 120))
        with urlopen(request, timeout=timeout) as response:
            body = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        if exc.code == 401:
            raise AIAnalyzerError("AI 令牌无效或已失效") from exc
        if exc.code == 429:
            raise AIAnalyzerError("AI 请求过于频繁，请稍后重试") from exc
        raise AIAnalyzerError(f"AI 服务暂时不可用（{exc.code}）") from exc
    except (URLError, TimeoutError) as exc:
        raise AIAnalyzerError("无法连接学校 AI 网关") from exc
    except (UnicodeDecodeError, json.JSONDecodeError, KeyError, IndexError) as exc:
        raise AIAnalyzerError("AI 服务返回格式异常") from exc

    try:
        content = body["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise AIAnalyzerError("AI 服务没有返回分析结果") from exc
    return _extract_json(content)


def generate_ai_report(user_data, analysis_result):
    """调用学校网关，生成结构化天赋解读。"""
    # 不发送登录账号、邮箱或 authUserId，只发送完成分析所需的球场数据。
    safe_profile = {
        "height": user_data.get("height"),
        "weight": user_data.get("weight"),
        "armSpan": user_data.get("armSpan"),
        "verticalJump": user_data.get("verticalJump"),
        "runningJump": user_data.get("runningJump"),
        "position": user_data.get("position"),
        "playStyle": user_data.get("playStyle", []),
    }
    safe_result = {
        "matchedStar": analysis_result.get("matchedStar"),
        "scores": analysis_result.get("scores", {}),
        "totalScore": analysis_result.get("totalScore"),
    }
    messages = [
        {
            "role": "system",
            "content": (
                "你是一名友善、务实的篮球训练顾问。基础评分已经由本地算法完成，"
                "不得修改或质疑这些分数。请根据数据生成简洁、可执行的中文建议。"
                "不要作医疗诊断；涉及伤病时提醒咨询专业人士。"
                "只输出 JSON，不要输出 Markdown。JSON 字段必须为："
                "summary(string), strengths(string[]), improvements(string[]), "
                "trainingPlan([{title,frequency,detail}]), encouragement(string)。"
                "此外必须生成 generatedTemplate 对象，字段为："
                "name(原创中文模板名), nickname(有记忆点的绰号), position(场上定位), "
                "archetype(一句话类型定位), playStyle(string[]), signatureMoves(string[]), "
                "description(模板打法说明), developmentPath(成长路线)。"
                "模板必须根据用户数据原创，不得直接使用真实 NBA 球员姓名作为模板名；"
                "可以把本地匹配球星仅作为打法参考。"
                "strengths、improvements、trainingPlan 各不超过 4 项。"
            ),
        },
        {
            "role": "user",
            "content": json.dumps(
                {"profile": safe_profile, "analysis": safe_result},
                ensure_ascii=False,
            ),
        },
    ]
    return _normalize_report(_request_ai_json(messages, max_tokens=1000, temperature=0.55))


def generate_player_metadata(submission):
    """为管理员通过的新球星补全资料，并给视觉占位素材提供主题参数。"""
    safe_submission = {
        key: str(submission.get(key) or "").strip()[:500]
        for key in (
            "name", "name_cn", "nickname", "team", "team_abbr", "position",
            "height", "weight", "honors", "action_description",
        )
    }
    messages = [
        {
            "role": "system",
            "content": (
                "你是篮球资料编辑。根据用户提交的信息补全球员资料。"
                "不得杜撰具体冠军、奖项、球队或身体数据；不确定的事实使用空字符串。"
                "如果这是非知名或无法识别的球员，只能基于用户已提供的信息撰写中性介绍。"
                "只输出 JSON，字段必须为：nameCn, nickname, team, teamAbbr, position, "
                "height, weight, honors, actionDescription, profileSummary，"
                "以及 visualTheme 对象：primaryColor, secondaryColor, jerseyNumber, pose。"
                "颜色必须是 #RRGGBB；pose 是不超过 12 个字的篮球动作名称。"
            ),
        },
        {
            "role": "user",
            "content": json.dumps(safe_submission, ensure_ascii=False),
        },
    ]
    raw = _request_ai_json(messages, max_tokens=700, temperature=0.25)
    theme = raw.get("visualTheme", {}) if isinstance(raw.get("visualTheme"), dict) else {}

    def clean(field, limit=200):
        return str(raw.get(field, "")).strip()[:limit]

    def color(field, fallback):
        value = str(theme.get(field, "")).strip()
        if len(value) == 7 and value.startswith("#") and all(
            char in "0123456789abcdefABCDEF" for char in value[1:]
        ):
            return value
        return fallback

    return {
        "nameCn": clean("nameCn", 40),
        "nickname": clean("nickname", 60),
        "team": clean("team", 80),
        "teamAbbr": clean("teamAbbr", 12),
        "position": clean("position", 20),
        "height": clean("height", 30),
        "weight": clean("weight", 30),
        "honors": clean("honors", 300),
        "actionDescription": clean("actionDescription", 400),
        "profileSummary": clean("profileSummary", 400),
        "visualTheme": {
            "primaryColor": color("primaryColor", "#FF6B00"),
            "secondaryColor": color("secondaryColor", "#151515"),
            "jerseyNumber": str(theme.get("jerseyNumber", "")).strip()[:3],
            "pose": str(theme.get("pose", "持球突破")).strip()[:20],
        },
    }
