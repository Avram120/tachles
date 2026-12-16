"""Phase 2 client area: access types, published plans, progress, members, client tasks, pulse, messages, PDF."""
import json
import psycopg, pytest
from conftest import ADMIN

VIEW = {"v": 1, "recs": [
    {"id": "r1", "num": 1, "title": "ראשונה", "tasks": [{"id": "t1", "what": "א"}, {"id": "t2", "what": "ב"}]},
    {"id": "r2", "num": 2, "title": "שנייה", "tasks": [{"id": "t3", "what": "ג"}]},
]}


def switch(cur, email):
    """Change the signed-in user inside the same transaction (no rollback)."""
    cur.execute("select set_config('request.jwt.claims', %s, true)",
                (json.dumps({"email": email, "role": "authenticated"}),))
    return cur


def expect_raise(cur, match, sql, args=()):
    """Assert the statement fails, keeping the transaction usable (savepoint)."""
    cur.execute("savepoint x")
    with pytest.raises(psycopg.errors.Error, match=match):
        cur.execute(sql, args)
    cur.execute("rollback to savepoint x")


def publish(cur, bid, view=VIEW):
    return cur.execute("select publish_plan(%s, %s::jsonb)", (bid, json.dumps(view))).fetchone()[0]


def published(seeded, as_user):
    """Admin publishes A's plan; a@x.com is A's member. Returns admin cursor."""
    cur = as_user(ADMIN)
    publish(cur, seeded["a"])
    return cur


def set_task(cur, bid, task, status, week=None, reason=None, note=None):
    cur.execute("select set_task(%s, %s, %s, %s, %s, %s)", (bid, task, status, week, reason, note))


def test_publish_plan_admin_only(seeded, as_user):
    cur = as_user("a@x.com")
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        publish(cur, seeded["a"])
    cur = as_user(ADMIN)
    assert publish(cur, seeded["a"]) == 1
    assert publish(cur, seeded["a"]) == 2


def test_publish_sets_stage(seeded, as_user):
    cur = published(seeded, as_user)
    stage, at = cur.execute("select stage, published_at from businesses where id=%s", (seeded["a"],)).fetchone()
    assert stage == "published" and at is not None
    cur.execute("update businesses set stage='view_only' where id=%s", (seeded["a"],))
    publish(cur, seeded["a"])
    stage, at2 = cur.execute("select stage, published_at from businesses where id=%s", (seeded["a"],)).fetchone()
    assert stage == "view_only" and at2 == at


def test_set_members_replaces_and_normalizes(seeded, as_user):
    cur = as_user("a@x.com")
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        cur.execute("select set_members(%s, %s, %s)", (seeded["a"], ["z@x.com"], "z@x.com"))
    cur = as_user(ADMIN)
    cur.execute("select set_members(%s, %s, %s)",
                (seeded["a"], [" Dana@X.com ", "dana@x.com", "Moshe@x.com"], "DANA@x.com"))
    rows = cur.execute("select email, is_primary from members where business_id=%s order by email", (seeded["a"],)).fetchall()
    assert rows == [("dana@x.com", True), ("moshe@x.com", False)]
    with pytest.raises(psycopg.errors.RaiseException):
        cur.execute("select set_members(%s, %s, %s)", (seeded["a"], ["q@x.com"], "other@x.com"))
    cur = as_user(ADMIN)
    cur.execute("select set_members(%s, %s, %s)", (seeded["a"], [], None))  # pdf_only: nobody logs in
    assert cur.execute("select count(*) from members where business_id=%s", (seeded["a"],)).fetchone()[0] == 0


def test_member_reads_own_plan(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    rows = cur.execute("select business_id, version, view->'recs'->0->>'id' from published_plans").fetchall()
    assert rows == [(seeded["a"], 1, "r1")]
    home = cur.execute("select business_id, track, view_only from client_home()").fetchall()
    assert home == [(seeded["a"], "diagnosis", False)]


def test_member_cannot_read_other_business(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    cur.execute("insert into task_progress(business_id, task_id, status) values (%s, 't1', 'done')", (seeded["b"],))
    cur.execute("insert into client_tasks(business_id, rec_id, what, created_by) values (%s, 'r1', 'x', 'b@x.com')", (seeded["b"],))
    switch(cur, "a@x.com")
    assert cur.execute("select count(*) from published_plans where business_id=%s", (seeded["b"],)).fetchone()[0] == 0
    assert cur.execute("select count(*) from task_progress where business_id=%s", (seeded["b"],)).fetchone()[0] == 0
    assert cur.execute("select count(*) from client_tasks where business_id=%s", (seeded["b"],)).fetchone()[0] == 0
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        set_task(cur, seeded["b"], "t1", "done")


def test_stranger_sees_nothing_v2(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("insert into task_progress(business_id, task_id, status) values (%s, 't1', 'done')", (seeded["a"],))
    switch(cur, "s@x.com")
    for t in ("published_plans", "task_progress", "client_tasks", "businesses", "msg_templates"):
        assert cur.execute(f"select count(*) from {t}").fetchone()[0] == 0, t
    assert cur.execute("select count(*) from client_home()").fetchone()[0] == 0
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        set_task(cur, seeded["a"], "t1", "done")


def test_pdf_only_member_sees_nothing(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("select set_track(%s, 'pdf_only')", (seeded["a"],))
    cur.execute("insert into task_progress(business_id, task_id, status) values (%s, 't1', 'done')", (seeded["a"],))
    switch(cur, "a@x.com")
    assert cur.execute("select can_access(%s)", (seeded["a"],)).fetchone()[0] is False
    for t in ("published_plans", "task_progress", "client_tasks", "businesses"):
        assert cur.execute(f"select count(*) from {t}").fetchone()[0] == 0, t
    assert cur.execute("select count(*) from client_home()").fetchone()[0] == 0
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        set_task(cur, seeded["a"], "t1", "done")


def test_set_task_roundtrip(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "A@x.com")
    set_task(cur, seeded["a"], "t1", "doing", "2026-11-15")
    row = cur.execute("select status, week_of::text, updated_by from task_progress where business_id=%s and task_id='t1'",
                      (seeded["a"],)).fetchone()
    assert row == ("doing", "2026-11-15", "a@x.com")
    set_task(cur, seeded["a"], "t1", "done", "2026-11-15", None, "הלך טוב")
    row = cur.execute("select status, note from task_progress where business_id=%s and task_id='t1'", (seeded["a"],)).fetchone()
    assert row == ("done", "הלך טוב")
    seen = cur.execute("select last_seen_at from members where business_id=%s", (seeded["a"],)).fetchone()[0]
    assert seen is not None
    # member cannot write progress directly
    with pytest.raises(psycopg.errors.Error):
        cur.execute("insert into task_progress(business_id, task_id, status) values (%s, 't2', 'done')", (seeded["a"],))


def test_set_task_unknown_task_raises(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    with pytest.raises(psycopg.errors.RaiseException, match="unknown_task"):
        set_task(cur, seeded["a"], "nope", "done")


def test_view_only_then_coaching(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    set_task(cur, seeded["a"], "t1", "done")
    switch(cur, ADMIN)
    cur.execute("update businesses set published_at = now() - interval '91 days' where id=%s", (seeded["a"],))
    switch(cur, "a@x.com")
    assert cur.execute("select view_only from client_home()").fetchone()[0] is True
    expect_raise(cur, "view_only", "select set_task(%s, 't2', 'done', null)", (seeded["a"],))
    expect_raise(cur, "view_only", "select add_client_task(%s, 'r1', 'x')", (seeded["a"],))
    expect_raise(cur, "forbidden", "select mark_view_only()")
    switch(cur, ADMIN)
    assert cur.execute("select mark_view_only()").fetchone()[0] == 1
    assert cur.execute("select stage from businesses where id=%s", (seeded["a"],)).fetchone()[0] == "view_only"
    cur.execute("select set_track(%s, 'coaching')", (seeded["a"],))
    assert cur.execute("select stage, track from businesses where id=%s", (seeded["a"],)).fetchone() == ("published", "coaching")
    switch(cur, "a@x.com")
    assert cur.execute("select view_only from client_home()").fetchone()[0] is False
    set_task(cur, seeded["a"], "t2", "doing")
    rows = cur.execute("select task_id, status from task_progress where business_id=%s order by task_id", (seeded["a"],)).fetchall()
    assert rows == [("t1", "done"), ("t2", "doing")]


def test_republish_keeps_progress(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    set_task(cur, seeded["a"], "t1", "done")
    set_task(cur, seeded["a"], "t3", "doing")
    switch(cur, ADMIN)
    view2 = {"v": 1, "recs": [{"id": "r1", "num": 1, "title": "ראשונה", "tasks": [{"id": "t1", "what": "א"}, {"id": "t9", "what": "ט"}]}]}
    assert publish(cur, seeded["a"], view2) == 2
    switch(cur, "a@x.com")
    assert cur.execute("select status from task_progress where business_id=%s and task_id='t1'", (seeded["a"],)).fetchone()[0] == "done"
    set_task(cur, seeded["a"], "t9", "doing")
    with pytest.raises(psycopg.errors.RaiseException, match="unknown_task"):
        set_task(cur, seeded["a"], "t3", "done")


def test_pulse_admin_only_and_counts(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("update businesses set stage='owner_work', phone='050' where id=%s", (seeded["b"],))
    switch(cur, "a@x.com")
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        cur.execute("select * from pulse()")
    cur = as_user(ADMIN)
    publish(cur, seeded["a"])
    cur.execute("update businesses set stage='owner_work', phone='050' where id=%s", (seeded["b"],))
    switch(cur, "a@x.com")
    week = cur.execute("select (d - extract(dow from d)::int)::text from (select (now() at time zone 'Asia/Jerusalem')::date d) x").fetchone()[0]
    set_task(cur, seeded["a"], "t1", "done", week)
    set_task(cur, seeded["a"], "t2", "doing", week)
    cur.execute("select touch()")
    switch(cur, ADMIN)
    rows = {r[0]: r for r in cur.execute(
        "select business_id, stage, day, last_seen, done_7d, picked_this_week, open_tasks, phone, published_at from pulse()").fetchall()}
    a = rows[seeded["a"]]
    assert a[1] == "published" and a[2] == 1 and a[3] is not None
    assert (a[4], a[5], a[6]) == (1, 2, 2)  # done t1; picked t1+t2; open t2+t3
    b = rows[seeded["b"]]
    assert b[1] == "owner_work" and b[2] is None and b[8] is None and b[7] == "050"


def test_client_task_add_edit_delete_own_only(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    cur.execute("select set_members(%s, %s, %s)", (seeded["b"], ["b@x.com"], "b@x.com"))
    switch(cur, "a@x.com")
    cid = cur.execute("select add_client_task(%s, 'r1', '  משימה שלי  ')", (seeded["a"],)).fetchone()[0]
    assert cid.startswith("c")
    row = cur.execute("select rec_id, what, created_by from client_tasks where id=%s", (cid,)).fetchone()
    assert row == ("r1", "משימה שלי", "a@x.com")
    cur.execute("select edit_client_task(%s, 'שונה')", (cid,))
    assert cur.execute("select what from client_tasks where id=%s", (cid,)).fetchone()[0] == "שונה"
    switch(cur, "b@x.com")
    with pytest.raises(psycopg.errors.RaiseException, match="forbidden"):
        cur.execute("select edit_client_task(%s, 'פריצה')", (cid,))
    cur = as_user(ADMIN)
    publish(cur, seeded["a"])
    switch(cur, "a@x.com")
    with pytest.raises(psycopg.errors.RaiseException, match="unknown_rec"):
        cur.execute("select add_client_task(%s, 'r404', 'x')", (seeded["a"],))
    cur = as_user(ADMIN)
    publish(cur, seeded["a"])
    switch(cur, "a@x.com")
    cid = cur.execute("select add_client_task(%s, 'r2', 'עוד')", (seeded["a"],)).fetchone()[0]
    cur.execute("select delete_client_task(%s)", (cid,))
    assert cur.execute("select count(*) from client_tasks where id=%s", (cid,)).fetchone()[0] == 0
    switch(cur, ADMIN)
    assert cur.execute("select deleted from client_tasks where id=%s", (cid,)).fetchone()[0] is True


def test_set_task_accepts_client_task(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    cid = cur.execute("select add_client_task(%s, 'r1', 'שלי')", (seeded["a"],)).fetchone()[0]
    set_task(cur, seeded["a"], cid, "done")
    assert cur.execute("select status from task_progress where task_id=%s", (cid,)).fetchone()[0] == "done"
    cur.execute("select delete_client_task(%s)", (cid,))
    with pytest.raises(psycopg.errors.RaiseException, match="unknown_task"):
        set_task(cur, seeded["a"], cid, "doing")


def test_postpone_reason_flags_needs_help(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    set_task(cur, seeded["a"], "t1", "postponed", None, "need_help")
    set_task(cur, seeded["a"], "t2", "postponed", None, "no_time")
    set_task(cur, seeded["a"], "t3", "done", None, None, "סגרתי")
    switch(cur, ADMIN)
    row = cur.execute("select needs_help, last_note from pulse() where business_id=%s", (seeded["a"],)).fetchone()
    assert row == (1, "סגרתי")
    cur.execute("update task_progress set updated_at = now() - interval '15 days' where business_id=%s and task_id='t1'", (seeded["a"],))
    assert cur.execute("select needs_help from pulse() where business_id=%s", (seeded["a"],)).fetchone()[0] == 0


def test_not_relevant_counted(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    set_task(cur, seeded["a"], "t1", "not_relevant", None, "not_relevant", "לא מתאים לנו")
    cur.execute("select add_client_task(%s, 'r1', 'שלי')", (seeded["a"],))
    switch(cur, ADMIN)
    row = cur.execute("select not_relevant, client_added, open_tasks from pulse() where business_id=%s", (seeded["a"],)).fetchone()
    assert row == (1, 1, 3)  # open: t2, t3, client task


def test_msg_templates_admin_only(seeded, as_user):
    cur = as_user(ADMIN)
    keys = {r[0] for r in cur.execute("select key from msg_templates").fetchall()}
    assert {"quiet", "stuck", "moving", "new", "ending", "view_only", "help"} <= keys
    assert cur.execute("select bool_or(approved) from msg_templates").fetchone()[0] is False
    cur.execute("update msg_templates set text='x', approved=true where key='quiet'")
    for who in ("a@x.com", "s@x.com"):
        cur = as_user(who)
        assert cur.execute("select count(*) from msg_templates").fetchone()[0] == 0
        assert cur.execute("update msg_templates set text='y' returning key").fetchall() == []


def test_member_cannot_read_other_pdf(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    cur.execute("reset role")
    for bid in (seeded["a"], seeded["b"]):
        cur.execute("insert into storage.objects(bucket_id, name) values ('plans', %s)", (f"{bid}/plan.pdf",))
    cur.execute("insert into storage.objects(bucket_id, name) values ('plans', 'junk/plan.pdf')")
    cur.execute("set local role authenticated")
    switch(cur, "a@x.com")
    names = [r[0] for r in cur.execute("select name from storage.objects where bucket_id='plans'").fetchall()]
    assert names == [f"{seeded['a']}/plan.pdf"]
    switch(cur, "s@x.com")
    assert cur.execute("select count(*) from storage.objects where bucket_id='plans'").fetchone()[0] == 0
    switch(cur, ADMIN)
    assert cur.execute("select count(*) from storage.objects where bucket_id='plans'").fetchone()[0] == 3


def test_member_cannot_read_business_internals(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("update businesses set coaching_reason='פנימי', plan_hours=4, coaching_outcome='no' where id=%s", (seeded["a"],))
    switch(cur, "a@x.com")
    assert cur.execute("select count(*) from businesses").fetchone()[0] == 0
    assert cur.execute("select coaching_reason from businesses where id=%s", (seeded["a"],)).fetchall() == []
    assert [r[0] for r in cur.execute("select business_id from client_home()").fetchall()] == [seeded["a"]]


def test_partner_can_edit_partner_task(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    cur.execute("select set_members(%s, %s, %s)", (seeded["a"], ["a@x.com", "p@x.com"], "a@x.com"))
    cur.execute("select set_members(%s, %s, %s)", (seeded["b"], ["b@x.com"], "b@x.com"))
    switch(cur, "a@x.com")
    cid = cur.execute("select add_client_task(%s, 'r1', 'של השותף')", (seeded["a"],)).fetchone()[0]
    switch(cur, "b@x.com")
    expect_raise(cur, "forbidden", "select edit_client_task(%s, 'פריצה')", (cid,))
    expect_raise(cur, "forbidden", "select delete_client_task(%s)", (cid,))
    switch(cur, "p@x.com")
    cur.execute("select edit_client_task(%s, 'ערך השותף')", (cid,))
    assert cur.execute("select what from client_tasks where id=%s", (cid,)).fetchone()[0] == "ערך השותף"
    cur.execute("select delete_client_task(%s)", (cid,))
    assert cur.execute("select count(*) from client_tasks where id=%s", (cid,)).fetchone()[0] == 0
    expect_raise(cur, "forbidden", "select edit_client_task(%s, 'x')", (cid,))


def test_pulse_excludes_pdf_only(seeded, as_user):
    cur = published(seeded, as_user)  # A: published, then moved to PDF only
    cur.execute("update businesses set stage='owner_work' where id=%s", (seeded["b"],))
    ids = {r[0] for r in cur.execute("select business_id from pulse()").fetchall()}
    assert {seeded["a"], seeded["b"]} <= ids
    cur.execute("select set_track(%s, 'pdf_only')", (seeded["a"],))
    cur.execute("select set_track(%s, 'pdf_only')", (seeded["b"],))  # B: new PDF-only client, still owner_work
    ids = {r[0] for r in cur.execute("select business_id from pulse()").fetchall()}
    assert seeded["a"] not in ids and seeded["b"] not in ids
    cur.execute("select set_track(%s, 'coaching')", (seeded["a"],))
    assert seeded["a"] in {r[0] for r in cur.execute("select business_id from pulse()").fetchall()}


def test_set_task_note_length_limit(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    expect_raise(cur, "bad_note", "select set_task(%s, 't1', 'done', null, null, %s)", (seeded["a"], "א" * 1001))
    set_task(cur, seeded["a"], "t1", "done", None, None, "א" * 1000)
    assert len(cur.execute("select note from task_progress where business_id=%s and task_id='t1'",
                           (seeded["a"],)).fetchone()[0]) == 1000
