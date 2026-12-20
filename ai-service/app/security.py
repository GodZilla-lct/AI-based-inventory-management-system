"""Service token from the Node backend.

Node never forwards the user's own access token. For each call it signs a short-lived JWT
(HS256, AI_SHARED_SECRET, 60 s) that says who the user is and what they may see:

    {"iss": "stocksense-backend", "aud": "stocksense-ai", "sub": "<user id>", "role": "shop_manager",
     "scope": {"data": "assigned_locations", "locations": ["<location id>"], "retailer": null},
     "perms": ["stock:read", "sale:read", ...], "iat": ..., "exp": ...}

Every query template checks `perms` and narrows its Mongo filter with `scope`, the same rules
Node's own endpoints apply (PBAC + ABAC).
"""
from dataclasses import dataclass, field

import jwt
from fastapi import Header, HTTPException, Request

ISSUER = "stocksense-backend"
AUDIENCE = "stocksense-ai"
MAX_LIFETIME_S = 300


@dataclass(frozen=True)
class Scope:
    user_id: str
    role: str
    data: str  # all | assigned_locations | own_retailer
    location_ids: tuple[str, ...] = ()
    retailer_id: str | None = None
    perms: frozenset[str] = field(default_factory=frozenset)

    def can(self, perm: str) -> bool:
        return perm in self.perms

    @property
    def all_locations(self) -> bool:
        return self.data == "all"


def decode_service_token(token: str, secret: str) -> Scope:
    if not secret:
        raise HTTPException(503, "AI_SHARED_SECRET is not set on the AI service")
    try:
        claims = jwt.decode(token, secret, algorithms=["HS256"], audience=AUDIENCE, issuer=ISSUER,
                            options={"require": ["exp", "iat", "sub", "aud", "iss"]})
    except jwt.PyJWTError as err:
        raise HTTPException(401, f"invalid service token: {err}") from err
    if claims["exp"] - claims["iat"] > MAX_LIFETIME_S:
        raise HTTPException(401, "service token lives too long")
    scope = claims.get("scope") or {}
    return Scope(
        user_id=str(claims["sub"]),
        role=str(claims.get("role", "")),
        data=scope.get("data", "assigned_locations"),
        location_ids=tuple(str(x) for x in scope.get("locations") or ()),
        retailer_id=scope.get("retailer"),
        perms=frozenset(claims.get("perms") or ()),
    )


def require_scope(request: Request, authorization: str = Header("")) -> Scope:
    """FastAPI dependency for endpoints that read business data."""
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "missing service token")
    return decode_service_token(authorization[7:], request.app.state.settings.shared_secret)
