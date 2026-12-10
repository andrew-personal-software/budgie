import hashlib
import hmac
import secrets

from itsdangerous import BadSignature, Signer

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1


def _scrypt(pw: str, salt: bytes) -> bytes:
    return hashlib.scrypt(pw.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${salt.hex()}${_scrypt(pw, salt).hex()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        scheme, salt_hex, hash_hex = stored.split("$")
        if scheme != "scrypt":
            return False
        return hmac.compare_digest(_scrypt(pw, bytes.fromhex(salt_hex)), bytes.fromhex(hash_hex))
    except ValueError:
        return False



def sign_link(impression_id: int, secret: str, salt: str = "nl-click") -> str:
    return Signer(secret, salt=salt).sign(str(impression_id)).decode()


def unsign_link(token: str, secret: str, salt: str = "nl-click") -> int | None:
    if not secret:
        return None
    try:
        return int(Signer(secret, salt=salt).unsign(token))
    except (BadSignature, ValueError):
        return None


# Email links carry their own signature: only the owner gets the email, so a click on one
# counts as the owner's read even without the session cookie (e.g. a phone's mail app).
def sign_email_link(impression_id: int, secret: str) -> str:
    return sign_link(impression_id, secret, salt="nl-email-click")


def unsign_email_link(token: str, secret: str) -> int | None:
    return unsign_link(token, secret, salt="nl-email-click")
