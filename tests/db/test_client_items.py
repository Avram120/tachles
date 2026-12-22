"""Meeting summaries and documents (client_items): drafts stay with the admin; a member reads only
published items (and their files) of a business they can access."""
import psycopg, pytest
from conftest import ADMIN
from test_client_area import publish, switch, expect_raise, published


def add(cur, bid, kind="summary", title="סיכום", body="- החלטה", published_=False, with_file=False):
    iid = cur.execute("insert into client_items(business_id, kind, title, body) values (%s, %s, %s, %s) returning id",
                      (bid, kind, title, body)).fetchone()[0]
    if with_file:
        path = f"{bid}/{iid}.pdf"
        cur.execute("insert into storage.objects(bucket_id, name) values ('docs', %s)", (path,))
        cur.execute("update client_items set file_path=%s where id=%s", (path, iid))
    if published_:
        cur.execute("update client_items set published=true where id=%s", (iid,))
    return iid


def titles(cur):
    return sorted(r[0] for r in cur.execute("select title from client_items").fetchall())


def test_member_sees_only_published_items_of_own_business(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    add(cur, seeded["a"], title="טיוטה")
    add(cur, seeded["a"], title="פורסם", published_=True)
    add(cur, seeded["b"], title="של אחר", published_=True)
    assert titles(cur) == ["טיוטה", "פורסם", "של אחר"]  # admin sees everything
    switch(cur, "a@x.com")
    assert titles(cur) == ["פורסם"]
    switch(cur, "s@x.com")  # a stranger
    assert titles(cur) == []


def test_member_cannot_write_items(seeded, as_user):
    cur = published(seeded, as_user)
    iid = add(cur, seeded["a"], published_=True)
    switch(cur, "a@x.com")
    expect_raise(cur, "row-level security", "insert into client_items(business_id, kind, title) values (%s, 'summary', 'x')", (seeded["a"],))
    cur.execute("update client_items set title='שונה' where id=%s", (iid,))
    assert cur.rowcount == 0
    cur.execute("delete from client_items where id=%s", (iid,))
    assert cur.rowcount == 0
    switch(cur, ADMIN)
    assert titles(cur) == ["סיכום"]


def test_no_access_before_the_plan_is_published(seeded, as_user):
    cur = as_user(ADMIN)
    add(cur, seeded["a"], published_=True)  # the item is published, the plan is not
    switch(cur, "a@x.com")
    assert titles(cur) == []


def test_published_at_follows_the_flag(seeded, as_user):
    cur = published(seeded, as_user)
    iid = add(cur, seeded["a"])
    at = lambda: cur.execute("select published_at from client_items where id=%s", (iid,)).fetchone()[0]
    assert at() is None
    cur.execute("update client_items set published=true where id=%s", (iid,))
    assert at() is not None
    cur.execute("update client_items set published=false where id=%s", (iid,))
    assert at() is None


def test_document_rules(seeded, as_user):
    cur = published(seeded, as_user)
    iid = add(cur, seeded["a"], kind="doc", title="מסמך")
    expect_raise(cur, "check", "update client_items set published=true where id=%s", (iid,))  # no file yet
    expect_raise(cur, "check", "update client_items set file_path='other/place.pdf' where id=%s", (iid,))
    expect_raise(cur, "check", "insert into client_items(business_id, kind, title) values (%s, 'note', 'x')", (seeded["a"],))


def test_member_reads_a_file_only_through_a_published_item(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    add(cur, seeded["a"], kind="doc", title="טיוטה", with_file=True)
    pub = add(cur, seeded["a"], kind="doc", title="פורסם", with_file=True, published_=True)
    add(cur, seeded["b"], kind="doc", title="של אחר", with_file=True, published_=True)
    cur.execute("insert into storage.objects(bucket_id, name) values ('docs', %s)", (f"{seeded['a']}/orphan.pdf",))
    files = lambda: sorted(r[0] for r in cur.execute("select name from storage.objects where bucket_id='docs'").fetchall())
    assert len(files()) == 4  # admin
    switch(cur, "a@x.com")
    assert files() == [f"{seeded['a']}/{pub}.pdf"]
    switch(cur, "s@x.com")
    assert files() == []
    switch(cur, ADMIN)
    cur.execute("update client_items set published=false where id=%s", (pub,))
    switch(cur, "a@x.com")
    assert files() == []


def test_shared_document_accepts_only_a_google_address(seeded, as_user):
    cur = published(seeded, as_user)
    gid = "1rpVoCc44JWcaplRNW98SwaLPzRJZD9r56xH5IBeX72s"
    iid = cur.execute("insert into client_items(business_id, kind, title) values (%s, 'shared', 'נוהל') returning id",
                      (seeded["a"],)).fetchone()[0]
    expect_raise(cur, "check", "update client_items set published=true where id=%s", (iid,))  # no link yet
    for bad in ("https://evil.example/document/d/" + gid, "http://docs.google.com/document/d/" + gid,
                "https://docs.google.com/forms/d/" + gid, "javascript:alert(1)", "https://docs.google.com/document/d/x"):
        expect_raise(cur, "check", "update client_items set url=%s where id=%s", (bad, iid))
    cur.execute("update client_items set url=%s, published=true where id=%s",
                ("https://docs.google.com/document/d/" + gid + "/edit?usp=sharing", iid))
    switch(cur, "a@x.com")
    assert cur.execute("select kind, url is not null from client_items").fetchall() == [("shared", True)]


def mtask(cur, bid, item, what="רשימת חובות"):
    return cur.execute("insert into meeting_tasks(business_id, item_id, what) values (%s, %s, %s) returning id",
                       (bid, item, what)).fetchone()[0]


def test_meeting_tasks_reach_the_client_only_with_a_published_summary(seeded, as_user):
    cur = published(seeded, as_user)
    draft = add(cur, seeded["a"], title="טיוטה")
    pub = add(cur, seeded["a"], title="פורסם", published_=True)
    t_draft, t_pub = mtask(cur, seeded["a"], draft, "מהטיוטה"), mtask(cur, seeded["a"], pub, "מהסיכום")
    seen = lambda: sorted(r[0] for r in cur.execute("select what from meeting_tasks").fetchall())
    assert seen() == ["מהטיוטה", "מהסיכום"]
    switch(cur, "a@x.com")
    assert seen() == ["מהסיכום"]
    cur.execute("select set_task(%s, %s, 'done', null, null, null)", (seeded["a"], t_pub))
    expect_raise(cur, "unknown_task", "select set_task(%s, %s, 'done', null, null, null)", (seeded["a"], t_draft))
    expect_raise(cur, "row-level security", "insert into meeting_tasks(business_id, item_id, what) values (%s, %s, 'x')", (seeded["a"], pub))
    cur.execute("delete from meeting_tasks where id=%s", (t_pub,))
    assert cur.rowcount == 0
    switch(cur, "s@x.com")
    assert seen() == []
    switch(cur, ADMIN)
    assert cur.execute("select status from task_progress where task_id=%s", (t_pub,)).fetchone()[0] == "done"
    row = [r for r in cur.execute("select business_id, done_7d, open_tasks from pulse()").fetchall() if r[0] == seeded["a"]][0]
    assert row[1] == 1  # the meeting task the client finished is counted
    cur.execute("update client_items set published=false where id=%s", (pub,))
    switch(cur, "a@x.com")
    assert seen() == []
    expect_raise(cur, "unknown_task", "select set_task(%s, %s, 'todo', null, null, null)", (seeded["a"], t_pub))


def test_meeting_task_rules(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    summary = add(cur, seeded["a"], published_=True)
    doc = add(cur, seeded["a"], kind="doc", title="מסמך")
    expect_raise(cur, "bad_item", "insert into meeting_tasks(business_id, item_id, what) values (%s, %s, 'x')", (seeded["b"], summary))
    expect_raise(cur, "bad_item", "insert into meeting_tasks(business_id, item_id, what) values (%s, %s, 'x')", (seeded["a"], doc))
    tid = mtask(cur, seeded["a"], summary)
    switch(cur, "a@x.com")
    cur.execute("select set_task(%s, %s, 'doing', null, null, null)", (seeded["a"], tid))
    switch(cur, ADMIN)
    cur.execute("delete from meeting_tasks where id=%s", (tid,))
    assert cur.execute("select count(*) from task_progress where task_id=%s", (tid,)).fetchone()[0] == 0  # marks go with the task
    tid = mtask(cur, seeded["a"], summary)
    cur.execute("delete from client_items where id=%s", (summary,))
    assert cur.execute("select count(*) from meeting_tasks where id=%s", (tid,)).fetchone()[0] == 0
