from newsletter.auth import hash_password, sign_link, unsign_link, verify_password


def test_password_roundtrip():
    h = hash_password("hunter2")
    assert h.startswith("scrypt$")
    assert verify_password("hunter2", h)
    assert not verify_password("hunter3", h)
    assert hash_password("hunter2") != h
    assert not verify_password("hunter2", "garbage")
    assert not verify_password("hunter2", "")


def test_link_token_tamper_rejected():
    s = "link-secret"
    assert unsign_link(sign_link(7, s), s) == 7
    assert unsign_link(sign_link(7, s)[:-1] + "x", s) is None
    assert unsign_link("7", s) is None
    assert unsign_link(sign_link(7, "other"), s) is None

