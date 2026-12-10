from datetime import date
from html import escape
from typing import Protocol
from urllib.parse import urlparse

import resend
from sqlalchemy import select
from sqlalchemy.orm import Session

from newsletter.config import Settings
from newsletter.models import Issue
from newsletter.posts import issue_posts

FAILED = "Today's issue failed"


class Sender(Protocol):
    def send(self, to: str, subject: str, text: str, html: str) -> None: ...


class ResendSender:
    def __init__(self, api_key: str, from_addr: str):
        self.api_key = api_key
        self.from_addr = from_addr

    def send(self, to: str, subject: str, text: str, html: str) -> None:
        resend.api_key = self.api_key
        resend.Emails.send({"from": self.from_addr, "to": [to], "subject": subject, "text": text, "html": html})


def _meta(p: dict) -> str:
    # Same line as the page's issue.html.
    parts = [p["source"]] + ([p["author"]] if p["author"] else []) + [p["length"]]
    return ", ".join(parts + (["subscribers only"] if p["is_teaser"] else []))


def _thumbnail(href: str, src: str | None) -> str:
    if not src:
        return ""
    return (f'<a href="{escape(href)}"><img src="{escape(src)}" alt="" width="240" height="135" '
            f'style="display:block;border-radius:6px"></a>')


def compose_daily_email(issue: Issue | None, posts: list[dict], base_url: str) -> tuple[str, str, str]:
    """Returns (subject, text, html). The body is a "Read at <host>" line, then the posts, each through
    its `/e/…` email click link, which logs the read. With no posts, it is one line that links the page."""
    root = base_url.rstrip("/")
    link = root + "/"
    if issue is None or issue.status != "ok":
        line = f"{FAILED}: {'no issue was built' if issue is None else issue.error or 'unknown error'}."
        return FAILED, f"{line} {link}", f'<p>{escape(line)} <a href="{escape(link)}">{escape(link)}</a></p>'
    if not posts:
        subject = "No new posts today"
        return subject, f"{subject}. {link}", f'<p>{subject}. <a href="{escape(link)}">{escape(link)}</a></p>'
    subject = "Today's 1 post is ready" if len(posts) == 1 else f"Today's {len(posts)} posts are ready"
    host = urlparse(root).netloc or root
    text = f"Read at {host}: {link}\n\n" + "\n\n".join(f"{p['title']}\n{_meta(p)}\n{root}{p['email_href']}" for p in posts)
    html = f'<p>Read at <a href="{escape(link)}">{escape(host)}</a></p>' + "".join(
        f'<p>{_thumbnail(root + p["email_href"], p.get("thumbnail_url"))}'
        f'<a href="{escape(root + p["email_href"])}">{escape(p["title"])}</a><br>'
        f'<span style="color:#5B6B7A">{escape(_meta(p))}</span></p>'
        for p in posts
    )
    return subject, text, html


def send_daily_email(session: Session, today: date, sender: Sender, settings: Settings) -> str:
    issue = session.scalar(select(Issue).where(Issue.issue_date == today))
    ok = issue is not None and issue.status == "ok"
    posts = issue_posts(session, issue, settings.link_signing_secret) if ok else []
    subject, text, html = compose_daily_email(issue, posts, settings.base_url)
    sender.send(settings.email_to, subject, text, html)
    return subject
