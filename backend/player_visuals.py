# -*- coding: utf-8 -*-
"""为尚无真实照片的新球星生成安全的 SVG 视觉占位素材。"""

import html
import os


def _initials(name):
    words = [word for word in name.replace("-", " ").split() if word]
    if not words:
        return "★"
    if len(words) == 1:
        return words[0][:2].upper()
    return (words[0][0] + words[-1][0]).upper()


def create_player_visuals(name, slug, theme, root_dir):
    """生成头像资料卡和带动画的动作图，返回相对资源路径。"""
    safe_name = html.escape(name)
    initials = html.escape(_initials(name))
    primary = theme.get("primaryColor", "#FF6B00")
    secondary = theme.get("secondaryColor", "#151515")
    number = html.escape(theme.get("jerseyNumber", "") or "★")
    pose = html.escape(theme.get("pose", "") or "持球突破")

    profile_relative = f"images/{slug}_profile.svg"
    action_relative = f"gifs/{slug}_action.svg"
    profile_path = os.path.join(root_dir, *profile_relative.split("/"))
    action_path = os.path.join(root_dir, *action_relative.split("/"))
    os.makedirs(os.path.dirname(profile_path), exist_ok=True)
    os.makedirs(os.path.dirname(action_path), exist_ok=True)

    profile_svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="{secondary}"/><stop offset="1" stop-color="{primary}"/>
  </linearGradient>
  <radialGradient id="glow"><stop stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="800" height="800" fill="url(#bg)"/>
<circle cx="640" cy="140" r="230" fill="url(#glow)"/>
<path d="M0 610L800 330V800H0Z" fill="#000" opacity=".22"/>
<circle cx="400" cy="315" r="135" fill="#0e0e0e" opacity=".88"/>
<path d="M180 800c15-205 91-315 220-315s205 110 220 315" fill="#0e0e0e" opacity=".9"/>
<circle cx="400" cy="315" r="99" fill="{primary}" opacity=".15"/>
<text x="400" y="350" text-anchor="middle" fill="#fff" font-size="110" font-weight="800" font-family="Arial,sans-serif">{initials}</text>
<text x="52" y="92" fill="#fff" opacity=".72" font-size="24" font-weight="700" font-family="Arial,sans-serif">COMMUNITY PLAYER CARD</text>
<text x="52" y="690" fill="#fff" font-size="48" font-weight="800" font-family="Arial,sans-serif">{safe_name}</text>
<text x="52" y="742" fill="#fff" opacity=".7" font-size="24" font-family="Arial,sans-serif">AI VISUAL · 待真实照片替换</text>
<text x="710" y="742" text-anchor="end" fill="#fff" opacity=".9" font-size="72" font-weight="900" font-family="Arial,sans-serif">{number}</text>
</svg>"""

    action_svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700" viewBox="0 0 1200 700">
<defs>
  <linearGradient id="court" x1="0" y1="0" x2="1" y2="1">
    <stop stop-color="{secondary}"/><stop offset="1" stop-color="#050505"/>
  </linearGradient>
  <filter id="blur"><feGaussianBlur stdDeviation="18"/></filter>
</defs>
<rect width="1200" height="700" fill="url(#court)"/>
<circle cx="940" cy="170" r="210" fill="{primary}" opacity=".22" filter="url(#blur)"/>
<path d="M0 560Q600 430 1200 560V700H0Z" fill="{primary}" opacity=".15"/>
<g stroke="#fff" stroke-opacity=".12" fill="none" stroke-width="4"><path d="M0 560Q600 430 1200 560"/><circle cx="600" cy="570" r="115"/></g>
<g fill="#080808">
  <circle cx="570" cy="200" r="58"/>
  <path d="M500 270Q570 230 640 280L690 480Q580 540 455 470Z"/>
  <path d="M510 300L315 410L350 452L535 365Z"/>
  <path d="M625 310L785 250L805 295L655 375Z"/>
  <path d="M510 470L390 645H465L575 515Z"/>
  <path d="M620 480L735 645H810L665 445Z"/>
</g>
<circle cx="835" cy="255" r="48" fill="{primary}">
  <animate attributeName="cy" values="255;420;255" dur="1.15s" repeatCount="indefinite"/>
  <animate attributeName="cx" values="835;805;835" dur="1.15s" repeatCount="indefinite"/>
</circle>
<path d="M787 255h96M835 207v96M801 220q70 35 68 70M801 290q70-35 68-70" stroke="#151515" stroke-width="5" fill="none">
  <animateTransform attributeName="transform" type="translate" values="0 0;-30 165;0 0" dur="1.15s" repeatCount="indefinite"/>
</path>
<text x="64" y="92" fill="#fff" font-size="52" font-weight="800" font-family="Arial,sans-serif">{safe_name}</text>
<text x="66" y="138" fill="{primary}" font-size="25" font-weight="700" font-family="Arial,sans-serif">{pose}</text>
<text x="1135" y="650" text-anchor="end" fill="#fff" opacity=".45" font-size="20" font-family="Arial,sans-serif">AI ANIMATED PLACEHOLDER</text>
</svg>"""

    with open(profile_path, "w", encoding="utf-8") as file:
        file.write(profile_svg)
    with open(action_path, "w", encoding="utf-8") as file:
        file.write(action_svg)
    return profile_relative, action_relative
