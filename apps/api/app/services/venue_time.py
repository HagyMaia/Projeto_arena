"""
Relógio da arena.

Convenção histórica do ArenaGo: `Booking.start_time/end_time` e `CourtBlock.*` guardam o
HORÁRIO DE PAREDE da arena rotulado como UTC ("19:00 na quadra" é gravado como 19:00Z).
Já `expires_at`, `created_at` e `paid_at` são instantes UTC reais.

Toda comparação entre "agora" e um horário de quadra deve usar `venue_now_wall`, nunca
`datetime.now(timezone.utc)`.
"""
from datetime import date, datetime, timedelta, timezone, tzinfo
from typing import Optional
from zoneinfo import ZoneInfo

DEFAULT_TIMEZONE = "America/Sao_Paulo"

# Estados cujo fuso não é o de Brasília. A coluna `timezone` nasceu com default de São Paulo,
# portanto arenas antigas desses estados ficaram com o valor padrão sem que ninguém o escolhesse.
_STATE_TIMEZONES = {
    "AM": "America/Manaus",
    "RR": "America/Boa_Vista",
    "RO": "America/Porto_Velho",
    "AC": "America/Rio_Branco",
    "MT": "America/Cuiaba",
    "MS": "America/Campo_Grande",
}


def is_valid_timezone(name: str) -> bool:
    try:
        ZoneInfo(name)
        return True
    except Exception:
        return False


def resolve_timezone_name(tz_name: Optional[str], state: Optional[str]) -> str:
    if tz_name and tz_name != DEFAULT_TIMEZONE and is_valid_timezone(tz_name):
        return tz_name
    return _STATE_TIMEZONES.get((state or "").strip().upper(), DEFAULT_TIMEZONE)


def venue_tz(venue) -> tzinfo:
    name = resolve_timezone_name(getattr(venue, "timezone", None), getattr(venue, "state", None))
    try:
        return ZoneInfo(name)
    except Exception:
        return timezone(timedelta(hours=-3))


def venue_now_wall(venue) -> datetime:
    """Agora no relógio da arena, na mesma convenção em que as reservas são gravadas."""
    return datetime.now(venue_tz(venue)).replace(tzinfo=timezone.utc)


def venue_today(venue) -> date:
    return venue_now_wall(venue).date()
