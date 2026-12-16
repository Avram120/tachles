"""Task 6b: client contact form → client_messages (+ email trigger), handled flag, pulse counts."""
import json
import psycopg, pytest
from conftest import ADMIN
from test_client_area import publish, switch, expect_raise, published


def send(cur, bid, body, task=None):
    return cur.execute("select send_message(%s, %s, %s)", (bid, task, body)).fetchone()[0]


def queued(cur):
    return cur.execute("select count(*) from net.http_request_queue").fetchone()[0]


def test_send_message_member_only(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    expect_raise(cur, "forbidden", "select send_message(%s, null, 'שלום')", (seeded["a"],))  # admin is not a member
    switch(cur, "s@x.com")
    expect_raise(cur, "forbidden", "select send_message(%s, null, 'שלום')", (seeded["a"],))
    switch(cur, "A@x.com")
    expect_raise(cur, "forbidden", "select send_message(%s, null, 'שלום')", (seeded["b"],))
    mid = send(cur, seeded["a"], "  יש לי שאלה  ", "t1")
    switch(cur, ADMIN)
    row = cur.execute("select business_id, author_email, task_id, body, handled from client_messages where id=%s", (mid,)).fetchone()
    assert row == (seeded["a"], "a@x.com", "t1", "יש לי שאלה", False)
    assert cur.execute("select last_seen_at from members where business_id=%s", (seeded["a"],)).fetchone()[0] is not None
    switch(cur, "a@x.com")
    expect_raise(cur, "unknown_task", "select send_message(%s, 'nope', 'x')", (seeded["a"],))
    expect_raise(cur, "bad_message", "select send_message(%s, null, '   ')", (seeded["a"],))
    expect_raise(cur, "bad_message", "select send_message(%s, null, %s)", (seeded["a"], "א" * 2001))
    assert send(cur, seeded["a"], "א" * 2000) is not None
    # no direct writes for members
    with pytest.raises(psycopg.errors.Error):
        cur.execute("insert into client_messages(business_id, author_email, body) values (%s, 'a@x.com', 'x')", (seeded["a"],))


def test_send_message_allowed_in_view_only(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("update businesses set published_at = now() - interval '120 days', stage='view_only' where id=%s", (seeded["a"],))
    switch(cur, "a@x.com")
    expect_raise(cur, "view_only", "select set_task(%s, 't1', 'done', null)", (seeded["a"],))
    assert send(cur, seeded["a"], "רוצה להמשיך בליווי") is not None
    assert cur.execute("select count(*) from client_messages").fetchone()[0] == 1


def test_send_message_rate_limited(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("insert into members(business_id, email) values (%s, 'p@x.com')", (seeded["a"],))
    switch(cur, "a@x.com")
    for i in range(9):
        send(cur, seeded["a"], f"הודעה {i}")
    switch(cur, "p@x.com")  # the limit is per business, partners share it
    send(cur, seeded["a"], "עשירית")
    expect_raise(cur, "rate_limited", "select send_message(%s, null, 'עוד אחת')", (seeded["a"],))
    switch(cur, ADMIN)
    cur.execute("update client_messages set created_at = now() - interval '25 hours' where business_id=%s", (seeded["a"],))
    switch(cur, "a@x.com")
    assert send(cur, seeded["a"], "יום חדש") is not None


def test_pdf_only_cannot_send(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("select set_track(%s, 'pdf_only')", (seeded["a"],))
    switch(cur, "a@x.com")
    expect_raise(cur, "forbidden", "select send_message(%s, null, 'שלום')", (seeded["a"],))


def test_member_reads_only_own_messages(seeded, as_user):
    cur = published(seeded, as_user)
    publish(cur, seeded["b"])
    cur.execute("insert into client_messages(business_id, author_email, body) values (%s, 'b@x.com', 'של B')", (seeded["b"],))
    switch(cur, "a@x.com")
    send(cur, seeded["a"], "של A")
    assert [r[0] for r in cur.execute("select body from client_messages").fetchall()] == ["של A"]
    assert cur.execute("update client_messages set handled = true returning id").fetchall() == []
    switch(cur, "s@x.com")
    assert cur.execute("select count(*) from client_messages").fetchone()[0] == 0
    switch(cur, ADMIN)
    cur.execute("select set_track(%s, 'pdf_only')", (seeded["a"],))
    switch(cur, "a@x.com")
    assert cur.execute("select count(*) from client_messages").fetchone()[0] == 0


def test_set_handled_admin_only(seeded, as_user):
    cur = published(seeded, as_user)
    switch(cur, "a@x.com")
    mid = send(cur, seeded["a"], "שאלה")
    expect_raise(cur, "forbidden", "select set_message_handled(%s, true)", (mid,))
    switch(cur, ADMIN)
    cur.execute("select set_message_handled(%s, true)", (mid,))
    assert cur.execute("select handled from client_messages where id=%s", (mid,)).fetchone()[0] is True
    cur.execute("select set_message_handled(%s, false)", (mid,))
    assert cur.execute("select handled from client_messages where id=%s", (mid,)).fetchone()[0] is False
    expect_raise(cur, "not_found", "select set_message_handled(gen_random_uuid(), true)")


def test_trigger_noop_without_secret(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("reset role")
    cur.execute("delete from vault.secrets where name='resend_api_key'")  # dev holds a real key; rolled back
    before = queued(cur)
    cur.execute("set local role authenticated")
    switch(cur, "a@x.com")
    assert send(cur, seeded["a"], "שלום") is not None
    cur.execute("reset role")
    assert queued(cur) == before


def test_trigger_queues_email_with_secret(seeded, as_user):
    """With a key in Vault the insert queues one Resend call (rolled back: never really sent)."""
    cur = published(seeded, as_user)
    cur.execute("update businesses set name='דני כהן', business='נגרות' where id=%s", (seeded["a"],))
    cur.execute("reset role")
    cur.execute("delete from vault.secrets where name='resend_api_key'")  # rolled back
    cur.execute("select vault.create_secret('test-key', 'resend_api_key')")
    before = queued(cur)
    cur.execute("set local role authenticated")
    switch(cur, "a@x.com")
    send(cur, seeded["a"], "מה עושים עם הגבייה?", "t1")
    cur.execute("reset role")
    assert queued(cur) == before + 1
    url, headers, body = cur.execute(
        "select url, headers, convert_from(body, 'utf8') from net.http_request_queue order by id desc limit 1").fetchone()
    mail = json.loads(body)
    assert url == "https://api.resend.com/emails"
    assert headers["Authorization"] == "Bearer test-key"
    assert mail["from"] == "תכל'ס <code@gutfarb.co.il>"
    assert ADMIN in mail["to"]
    assert mail["subject"] == "פנייה ממערכת תכל'ס – דני כהן (נגרות)"
    for part in ("דני כהן", "נגרות", "א", "מה עושים עם הגבייה?", "https://gutfarb.co.il/app/", "a@x.com"):
        assert part in mail["text"], part
    assert "גבייה" not in url


def test_pulse_counts_unhandled_messages(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("update businesses set email='dani@x.com' where id=%s", (seeded["a"],))
    switch(cur, "a@x.com")
    m1 = send(cur, seeded["a"], "ראשונה")
    send(cur, seeded["a"], "שנייה")
    switch(cur, ADMIN)
    row = cur.execute("select unhandled_messages, email, name, phone, coaching_outcome from pulse() where business_id=%s",
                      (seeded["a"],)).fetchone()
    assert row[0] == 2 and row[1] == "dani@x.com" and row[2] == "A"
    cur.execute("select set_message_handled(%s, true)", (m1,))
    assert cur.execute("select unhandled_messages from pulse() where business_id=%s", (seeded["a"],)).fetchone()[0] == 1


def test_partner_does_not_read_partners_messages(seeded, as_user):
    cur = published(seeded, as_user)
    cur.execute("select set_members(%s, %s, %s)", (seeded["a"], ["a@x.com", "p@x.com"], "a@x.com"))
    switch(cur, "a@x.com")
    send(cur, seeded["a"], "של A")
    switch(cur, "p@x.com")
    send(cur, seeded["a"], "של P")
    assert [r[0] for r in cur.execute("select body from client_messages").fetchall()] == ["של P"]


def test_signup_gate_allows_only_known_emails(seeded, conn):
    cur = conn.cursor()
    gate = lambda e: cur.execute("select public.hook_before_user_created(%s::jsonb)", (json.dumps({"user": {"email": e}}),)).fetchone()[0]
    assert gate("A@x.com") == {}
    assert gate(ADMIN) == {}
    assert gate("stranger@x.com")["error"]["message"] == "not_a_client"
    assert gate("")["error"]["http_code"] == 403
