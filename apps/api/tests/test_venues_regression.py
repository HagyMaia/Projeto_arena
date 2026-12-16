from decimal import Decimal
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.models.venue import Court, CourtImage
from app.schemas.venue import CourtResponse, parse_court_sport_types


def test_parse_court_sport_types_preserves_historical_sport():
    # Simula quadra legada que recebeu DEFAULT 'FOOTBALL' na coluna sport_types na migração 004
    assert parse_court_sport_types("BEACH_TENNIS", "FOOTBALL") == ["BEACH_TENNIS"]
    assert parse_court_sport_types("VOLLEYBALL", "FOOTBALL") == ["VOLLEYBALL"]
    assert parse_court_sport_types("FUTSAL", None) == ["FUTSAL"]
    assert parse_court_sport_types("FOOTBALL", "FOOTBALL") == ["FOOTBALL"]
    assert parse_court_sport_types("FOOTBALL", "FOOTBALL,FUTVOLLEY") == ["FOOTBALL", "FUTVOLLEY"]


def test_court_response_serializes_orm_sport_types_and_ordered_images():
    court = Court(
        id="c-reg-1",
        venue_id="v-reg-1",
        name="Quadra Areia Central",
        sport_type="BEACH_TENNIS",
        sport_types="FOOTBALL",
        surface="SAND",
        is_indoor=False,
        default_hourly_rate=Decimal("90.00"),
        is_active=True,
    )
    court.images = [
        CourtImage(id="img-2", court_id="c-reg-1", image_url="/api/v1/media/2", sort_order=0, is_primary=False),
        CourtImage(id="img-1", court_id="c-reg-1", image_url="/api/v1/media/1", sort_order=1, is_primary=True),
    ]

    resp = CourtResponse.model_validate(court)
    assert resp.sport_types == ["BEACH_TENNIS"]
    assert resp.images == ["/api/v1/media/1", "/api/v1/media/2"]
    assert resp.primary_image_url == "/api/v1/media/1"
    assert resp.image_url == "/api/v1/media/1"


@pytest.mark.asyncio
async def test_public_venues_list_detail_schedule_and_404():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/venues")
        assert res.status_code == 200
        venues = res.json()
        assert isinstance(venues, list)
        assert len(venues) > 0

        first = venues[0]
        slug = first["slug"]
        venue_id = first["id"]

        for court in first.get("courts", []):
            assert isinstance(court.get("sport_types"), list)
            assert len(court["sport_types"]) >= 1
            assert isinstance(court.get("images"), list)

        # Lookup por slug e por ID devem retornar 200
        res_slug = await client.get(f"/api/v1/venues/{slug}")
        assert res_slug.status_code == 200
        assert res_slug.json()["id"] == venue_id

        res_id = await client.get(f"/api/v1/venues/{venue_id}")
        assert res_id.status_code == 200
        assert res_id.json()["slug"] == slug

        # Grade horária e galeria pública devem retornar 200
        res_sched = await client.get(f"/api/v1/venues/{slug}/schedule")
        assert res_sched.status_code == 200
        assert res_sched.json()["venue_id"] == venue_id

        res_gal = await client.get(f"/api/v1/venues/{slug}/gallery")
        assert res_gal.status_code == 200
        assert isinstance(res_gal.json(), list)

        # Arena inexistente deve retornar 404 (não 500)
        res_404 = await client.get("/api/v1/venues/arena-que-nao-existe-99999")
        assert res_404.status_code == 404
