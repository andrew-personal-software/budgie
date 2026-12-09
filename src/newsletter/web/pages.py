from datetime import date, timedelta
from importlib.metadata import version

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from newsletter.auth import (
    SESSION_COOKIE,
    SESSION_MAX_AGE,
    check_session_token,
    make_session_token,
    unsign_email_link,
    unsign_link,
    verify_password,
)
from newsletter.clock import ET, go_live_at, issue_date_for
from newsletter.feedback import record_click, record_page_view
from newsletter.models import Event, Impression, Issue, Item, Source
from newsletter.posts import issue_posts, length_label
from newsletter.rank.issue import visible_issue
from newsletter.web.deps import get_db, now_of, owner_of

router = APIRouter()


def render(request: Request, name: str, status: int = 200, **ctx) -> HTMLResponse:
    ctx.setdefault("owner", owner_of(request))
    return request.app.state.templates.TemplateResponse(request, name, ctx, status_code=status)


def _last_live_date(now) -> date:
    today = issue_date_for(now)
    return today if now >= go_live_at(today) else today - timedelta(days=1)


def _issue_page(request: Request, session: Session, issue: Issue | None) -> HTMLResponse:
    owner = owner_of(request)
    if issue is not None and owner:
        record_page_view(session, issue.id, request.headers.get("user-agent"), now_of(request))
    posts = issue_posts(session, issue, request.app.state.settings.link_signing_secret) if issue else []
    return render(request, "issue.html", owner=owner, issue=issue, posts=posts)


@router.get("/", response_class=HTMLResponse)
def index(request: Request, session: Session = Depends(get_db)):
    return _issue_page(request, session, visible_issue(session, now_of(request)))


@router.get("/issue/{day}", response_class=HTMLResponse)
def issue_by_date(day: str, request: Request, session: Session = Depends(get_db)):
    try:
        d = date.fromisoformat(day)
    except ValueError:
        raise HTTPException(404) from None
    issue = session.scalar(select(Issue).where(Issue.issue_date == d, Issue.status == "ok"))
    if issue is None or d > _last_live_date(now_of(request)):
        raise HTTPException(404)
    return _issue_page(request, session, issue)


def read_history(session: Session) -> list[tuple[date, list[dict]]]:
    """The owner's clicked posts grouped by Eastern-time day, newest first.
    A post clicked more than once on a day is listed once, at its latest click."""
    rows = session.execute(
        select(Event.created_at, Item, Impression.features)
        .join(Item, Item.id == Event.item_id)
        .outerjoin(Impression, Impression.id == Event.impression_id)
        .where(Event.type == "click").order_by(Event.created_at.desc(), Event.id.desc())
    ).all()
    titles = dict(session.execute(select(Source.id, Source.title)).all())
    days: dict[date, list[dict]] = {}
    seen: set[tuple[date, int]] = set()
    for at, item, features in rows:
        local = at.astimezone(ET)
        key = (local.date(), item.id)
        if key in seen:
            continue
        seen.add(key)
        days.setdefault(local.date(), []).append({
            "url": item.url,
            "title": item.title,
            "source": titles.get((features or {}).get("source_id"), item.site_domain),
            "author": item.author,
            "length": length_label(item),
            "read_at": local,
        })
    return list(days.items())


@router.get("/history", response_class=HTMLResponse)
def history(request: Request, session: Session = Depends(get_db)):
    days = read_history(session) if owner_of(request) else []
    return render(request, "history.html", days=days)


@router.get("/archive", response_class=HTMLResponse)
def archive(request: Request, session: Session = Depends(get_db)):
    rows = session.execute(
        select(Issue.issue_date, func.count(Impression.id))
        .outerjoin(Impression, Impression.issue_id == Issue.id)
        .where(Issue.status == "ok", Issue.issue_date <= _last_live_date(now_of(request)))
        .group_by(Issue.id).order_by(Issue.issue_date.desc())
    ).all()
    return render(request, "archive.html", issues=rows)


@router.get("/sources", response_class=HTMLResponse)
def sources(request: Request, session: Session = Depends(get_db)):
    rows = session.scalars(select(Source).where(Source.status == "active").order_by(Source.title)).all()
    return render(request, "sources.html", sources=rows)


@router.get("/login", response_class=HTMLResponse)
def login_form(request: Request):
    return render(request, "login.html", error=None)


@router.post("/login")
def login(request: Request, password: str = Form("")):
    now = now_of(request)
    limiter = request.app.state.limiter
    if not limiter.allowed(now):
        return render(request, "login.html", status=429, error="Too many attempts. Try again later.")
    settings = request.app.state.settings
    if not settings.app_password_hash or not verify_password(password, settings.app_password_hash):
        limiter.record_failure(now)
        return render(request, "login.html", status=401, error="Wrong password.")
    resp = RedirectResponse("/", status_code=303)
    resp.set_cookie(SESSION_COOKIE, make_session_token(settings.session_secret), max_age=SESSION_MAX_AGE,
                    httponly=True, secure=True, samesite="lax")
    return resp


@router.post("/logout")
def logout():
    resp = RedirectResponse("/", status_code=303)
    resp.delete_cookie(SESSION_COOKIE, httponly=True, secure=True, samesite="lax")
    return resp


@router.get("/c/{token}")
def click(token: str, request: Request, session: Session = Depends(get_db)):
    settings = request.app.state.settings
    impression_id = unsign_link(token, settings.link_signing_secret)
    if impression_id is None:
        raise HTTPException(404)
    # Clicks count only with the owner's session cookie (not a bearer token).
    owner = check_session_token(request.cookies.get(SESSION_COOKIE), settings.session_secret)
    return _redirect_click(request, session, impression_id, owner)


@router.get("/e/{token}")
def email_click(token: str, request: Request, session: Session = Depends(get_db)):
    # Only the owner gets the email, so its signed links count as the owner's reads.
    impression_id = unsign_email_link(token, request.app.state.settings.link_signing_secret)
    if impression_id is None:
        raise HTTPException(404)
    return _redirect_click(request, session, impression_id, owner=True)


def _redirect_click(request: Request, session: Session, impression_id: int, owner: bool) -> RedirectResponse:
    item = record_click(session, impression_id, request.headers.get("user-agent"), now_of(request), owner)
    if item is None:
        raise HTTPException(404)
    return RedirectResponse(item.url, status_code=302)


@router.get("/healthz")
def healthz():
    return {"ok": True}


@router.get("/api/version")
def app_version():
    # public, unlike the rest of /api: hawk deploy checks it after a restart
    return {"version": version("newsletter")}
