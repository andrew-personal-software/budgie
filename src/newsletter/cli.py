import argparse
import json
import logging
import os
import random
import sys
from datetime import UTC, date, datetime
from getpass import getpass
from pathlib import Path

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from newsletter.auth import hash_password
from newsletter.clock import ET, issue_date_for
from newsletter.config import Settings, get_settings
from newsletter.db import sessionmaker_for
from newsletter.emailer import ResendSender, Sender, send_daily_email
from newsletter.http import PoliteClient
from newsletter.ingest.base import default_adapters
from newsletter.ingest.extract import extract_page, word_count
from newsletter.ingest.pipeline import ingest_all
from newsletter.ingest.sources import preview, seed_from_yaml, subscribe
from newsletter.models import Issue, Source
from newsletter.rank.issue import build_issue
from newsletter.rank.rules import RulesRanker
from newsletter.triage import (
    SPARROW_PROJECT,
    create_ticket,
    pending_ticket,
    probe,
    track_pending,
)

EMAIL_WINDOW_HOURS = (7, 8)  # ET: a timer that fires late (a boot after a missed run) outside this sends nothing


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="newsletter")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("seed", help="subscribe to every URL in a sources.yaml").add_argument("path", type=Path)
    i = sub.add_parser("ingest", help="fetch new posts from all active sources")
    i.add_argument("--seed", type=Path, help="first subscribe to new entries in this sources.yaml (no reactivation)")
    b = sub.add_parser("build", help="build the issue for a date (default: today, ET)")
    b.add_argument("--date", type=date.fromisoformat)
    e = sub.add_parser("email", help="send today's email now")
    e.add_argument("--job", action="store_true", help="timer mode: build a missing issue first; send only 07:00-08:00 ET")
    for name in ("preview", "subscribe"):
        c = sub.add_parser(name, help=f"{name} a source URL (for the web app)")
        c.add_argument("url")
        c.add_argument("--json", action="store_true", required=True)
    sub.add_parser("extract-json", help="extract each saved page in a manifest (for the parity report)").add_argument("manifest", type=Path)
    sub.add_parser("hash-password", help="print a hash for APP_PASSWORD_HASH")
    t = sub.add_parser("ticket", help="file a Sparrow task for each URL no adapter can read, and track it as pending")
    t.add_argument("urls", nargs="+")
    t.add_argument("--sources", type=Path, default=Path("sources.yaml"))
    t.add_argument("--project", default=SPARROW_PROJECT, help="Sparrow project key")
    t.add_argument("--parent", help="Sparrow parent task key, in the same project (e.g. BUDGIE-2)")
    t.add_argument("--sparrow", default=os.environ.get("SPARROW_BIN", "sparrow"), help="path to the sparrow CLI")
    return p


def email_job(session: Session, now: datetime, sender: Sender, settings: Settings) -> str | None:
    """The 07:00 timer. Builds today's issue if it is missing or failed, then sends. Outside 07:00-08:00 ET it does nothing."""
    local = now.astimezone(ET)
    if not EMAIL_WINDOW_HOURS[0] <= local.hour < EMAIL_WINDOW_HOURS[1]:
        return None
    today = local.date()
    if session.scalar(select(Issue.id).where(Issue.issue_date == today, Issue.status == "ok")) is None:
        build_issue(session, today, RulesRanker(), random.Random(), now)
    return send_daily_email(session, today, sender, settings)


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    if args.cmd == "hash-password":
        pw = getpass("Password: ")
        if not pw:
            print("empty password", file=sys.stderr)
            return 1
        print(hash_password(pw))
        return 0
    if args.cmd == "ticket":
        return _ticket(args)
    if args.cmd == "extract-json":
        return _extract_json(args.manifest)

    settings = get_settings()
    now = datetime.now(UTC)
    Session = sessionmaker_for(settings.database_url)

    if args.cmd == "preview":
        cfg = preview(args.url, PoliteClient(), default_adapters())
        print(json.dumps({"found": False} if cfg is None else {
            "found": True, "adapter": cfg.adapter, "title": cfg.title, "site_domain": cfg.site_domain,
            "preview_titles": cfg.preview_titles}))
        return 0
    if args.cmd == "subscribe":
        with Session() as session:
            source = subscribe(session, args.url, PoliteClient(), default_adapters(), now)
            print(json.dumps(None if source is None else {"id": source.id, "title": source.title}))
        return 0
    if args.cmd == "seed" or (args.cmd == "ingest" and args.seed):
        with Session() as session:
            results = seed_from_yaml(session, args.path if args.cmd == "seed" else args.seed, PoliteClient(),
                                     default_adapters(), now, reactivate=args.cmd == "seed")
        for url, source in results:
            print(f"ok      {url} -> {source.adapter}: {source.title}" if source else f"FAILED  {url} (no feed found)")
        if args.cmd == "seed":
            return 0 if all(s for _, s in results) else 1
    if args.cmd == "ingest":
        adapters = {a.name: a for a in default_adapters()}
        with Session() as session:
            results = ingest_all(session, PoliteClient(), adapters, now)
            titles = {s.id: s.title for s in session.query(Source)}
        for source_id, result in results.items():
            print(f"{'ok' if isinstance(result, int) else 'FAILED':7} {titles[source_id]}: {result}")
        return 0 if all(isinstance(r, int) for r in results.values()) else 1
    if args.cmd == "build":
        with Session() as session:
            issue = build_issue(session, args.date or issue_date_for(now), RulesRanker(), random.Random(), now)
            print(f"issue {issue.issue_date}: {issue.status}{' ' + issue.error if issue.error else ''}")
        return 0 if issue.status == "ok" else 1
    if args.cmd == "email":
        sender = ResendSender(settings.resend_api_key, settings.email_from)
        with Session() as session:
            if args.job:
                subject = email_job(session, now, sender, settings)
                print(subject or "outside the 07:00-08:00 ET window; not sent")
            else:
                print(send_daily_email(session, issue_date_for(now), sender, settings))
        return 0
    return 2


def _extract_json(manifest: Path) -> int:
    out = {}
    for page in json.loads(manifest.read_text()):
        # Decoded the way ingest decodes a response: the header charset, else httpx's detection.
        body = httpx.Response(200, content=Path(page["file"]).read_bytes(),
                              headers={"content-type": page.get("content_type") or "text/html"}).text
        ex = extract_page(body, page["url"])
        out[page["url"]] = {"title": ex.title, "author": ex.author, "word_count": word_count(ex.text),
                            "published_at": ex.published_at.isoformat() if ex.published_at else None}
    print(json.dumps(out))
    return 0


def _ticket(args) -> int:
    client, adapters = PoliteClient(), default_adapters()
    for url in args.urls:
        if (existing := pending_ticket(args.sources, url)) is not None:
            print(f"skip    {url} (already pending: {existing})")
            continue
        result = probe(url, client, adapters)
        if result.found is not None:
            print(f"found   {url} -> {result.found.adapter}: {result.found.title} (not ticketed; add it to sources)")
            continue
        key = create_ticket(result, args.project, args.sparrow, args.parent)
        track_pending(args.sources, url, key)
        print(f"ticket  {url} -> {key} (added to pending in {args.sources})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
