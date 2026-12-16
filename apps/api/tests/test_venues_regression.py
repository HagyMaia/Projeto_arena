from decimal import Decimal
import io
import pytest
from httpx import ASGITransport, AsyncClient
from PIL import Image
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models.organization import OrganizationMember
from app.models.user import User
from app.models.venue import Court, CourtImage, Venue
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


@pytest.mark.asyncio
async def test_manager_can_replace_cover_image_and_new_court_modalities():
    async with AsyncSessionLocal() as session:
        mgr_res = await session.execute(select(User).where(User.role == "MANAGER").limit(1))
        manager = mgr_res.scalar_one()
        mem_res = await session.execute(
            select(OrganizationMember).where(OrganizationMember.user_id == manager.id).limit(1)
        )
        membership = mem_res.scalar_one()
        venue_res = await session.execute(
            select(Venue).where(
                Venue.organization_id == membership.organization_id,
                Venue.is_deleted.is_(False),
            ).limit(1)
        )
        venue = venue_res.scalar_one()
        original_cover = venue.cover_image_url

    token = create_access_token(subject=manager.id, role="MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    # Gerar imagem PNG válida em memória
    img = Image.new("RGB", (64, 64), color=(16, 185, 129))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Substituir capa via upload oficial
        up_resp = await client.post(
            "/api/v1/media/upload",
            headers=headers,
            data={"asset_type": "COVER", "venue_id": venue.id},
            files={"file": ("nova_capa.png", buf.getvalue(), "image/png")},
        )
        assert up_resp.status_code == 200, up_resp.text
        new_url = up_resp.json()["url"]
        assert new_url.startswith("/api/v1/media/")

        # 2. Mídia pública deve responder 200 WebP e venue público deve refletir nova capa
        media_resp = await client.get(new_url)
        assert media_resp.status_code == 200
        assert media_resp.headers["content-type"] == "image/webp"

        venue_detail = await client.get(f"/api/v1/venues/{venue.slug}")
        assert venue_detail.status_code == 200
        assert venue_detail.json()["cover_image_url"] == new_url

        # 3. Nova quadra rejeita modalidade fora do padrão e aceita Futebol/Vôlei de Areia/Futevôlei
        bad_court = await client.post(
            "/api/v1/manager/venues/current/courts",
            headers=headers,
            json={
                "name": "Quadra Inválida",
                "sport_type": "PADEL",
                "sport_types": ["PADEL"],
                "surface": "SYNTHETIC_GRASS",
                "default_hourly_rate": 100,
            },
        )
        assert bad_court.status_code == 400

        ok_court = await client.post(
            "/api/v1/manager/venues/current/courts",
            headers=headers,
            json={
                "name": "Quadra Areia Padrão",
                "sport_type": "SAND_VOLLEYBALL",
                "sport_types": ["SAND_VOLLEYBALL", "FOOTVOLLEY"],
                "surface": "SAND",
                "default_hourly_rate": 110,
            },
        )
        assert ok_court.status_code == 200, ok_court.text
        created_court_id = ok_court.json()["court"]["id"]

        # Limpeza da quadra e restauração da capa original no banco isolado
        await client.delete(f"/api/v1/manager/venues/current/courts/{created_court_id}", headers=headers)
        await client.put(
            "/api/v1/manager/venues/current",
            headers=headers,
            json={"cover_image_url": original_cover or ""},
        )

        # 4. Endpoint de analytics do gestor e listagem de quadras devem responder 200 com contrato completo
        courts_resp = await client.get(
            f"/api/v1/manager/venues/current/courts?venue_id={venue.id}",
            headers=headers,
        )
        assert courts_resp.status_code == 200, courts_resp.text
        assert isinstance(courts_resp.json(), list)

        analytics_resp = await client.get(
            f"/api/v1/manager/analytics?venue_id={venue.id}&period=month",
            headers=headers,
        )
        assert analytics_resp.status_code == 200, analytics_resp.text
        an_data = analytics_resp.json()
        assert an_data["venue_id"] == venue.id
        for key in (
            "gross_revenue",
            "net_revenue",
            "mercadopago_fees",
            "arenago_commissions",
            "refunds_total",
            "confirmed_bookings",
            "pending_bookings",
            "cancelled_bookings",
            "occupancy_rate",
            "average_ticket",
            "new_customers",
            "recurring_customers",
        ):
            assert isinstance(an_data["kpis"][key], dict), f"KPI {key} deve ser objeto estruturado"
            assert "formatted_value" in an_data["kpis"][key]
            assert "value" in an_data["kpis"][key]
        for chart_key in (
            "revenue_evolution",
            "bookings_by_period",
            "revenue_by_court",
            "most_booked_sports",
            "payment_methods",
            "demand_heatmap",
            "period_comparison",
            "cancellations_refunds",
            "court_ranking",
        ):
            assert chart_key in an_data["charts"]
