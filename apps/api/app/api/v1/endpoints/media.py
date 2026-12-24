import io
import uuid
from typing import Optional, List
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from pydantic import BaseModel
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import require_roles
from app.models.media import MediaAsset
from app.models.organization import OrganizationMember
from app.models.venue import Court, CourtImage, Venue

router = APIRouter(prefix="/media", tags=["Mídia & Armazenamento de Imagens"])

ALLOWED_MIME_TYPES = {
    "image/jpeg": "JPEG",
    "image/jpg": "JPEG",
    "image/png": "PNG",
    "image/webp": "WEBP",
}

MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024  # 5MB


async def verify_venue_access(venue_id: str, payload: dict, db: AsyncSession) -> Venue:
    stmt = select(Venue).where(Venue.id == venue_id)
    res = await db.execute(stmt)
    venue = res.scalar_one_or_none()
    if not venue:
        raise HTTPException(status_code=404, detail="Arena não encontrada.")
    if payload.get("role") == "SUPERADMIN":
        return venue
    user_id = payload.get("sub")
    mem_stmt = select(OrganizationMember).where(
        OrganizationMember.organization_id == venue.organization_id,
        OrganizationMember.user_id == user_id,
        OrganizationMember.role != "EMPLOYEE",
    )
    mem_res = await db.execute(mem_stmt)
    if not mem_res.scalar_one_or_none():
        raise HTTPException(
            status_code=403,
            detail="Acesso negado: você não tem permissão para gerenciar imagens desta arena."
        )
    return venue


@router.post("/upload")
async def upload_media_asset(
    file: UploadFile = File(...),
    asset_type: str = Form(..., description="LOGO, COVER, GALLERY, COURT"),
    venue_id: str = Form(...),
    court_id: Optional[str] = Form(None),
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    """
    Realiza upload, otimização (WebP) e persistência de imagens no PostgreSQL.
    Armazena de forma durável sem dependência do filesystem volátil do servidor.
    """
    asset_type = asset_type.upper().strip()
    if asset_type not in ["LOGO", "COVER", "GALLERY", "COURT"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tipo de asset inválido. Permitidos: LOGO, COVER, GALLERY, COURT.",
        )

    # Validar autorização sobre a arena
    venue = await verify_venue_access(venue_id, payload, db)

    # Se court_id informado, validar pertencimento à arena
    if court_id:
        court_res = await db.execute(
            select(Court).where(Court.id == court_id, Court.venue_id == venue_id)
        )
        if not court_res.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Quadra informada não pertence a esta arena.",
            )

    # Validar tipo MIME
    content_type = file.content_type.lower() if file.content_type else ""
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Formato de arquivo não suportado. Utilize JPG, PNG ou WebP.",
        )

    # Ler dados e validar tamanho
    contents = await file.read()
    if len(contents) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O arquivo excede o limite máximo permitido de 5 MB.",
        )

    if len(contents) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo vazio.",
        )

    # Otimizar e converter para WebP via Pillow
    try:
        image = Image.open(io.BytesIO(contents))
        # Arquivo pequeno pode abrir em centenas de megabytes: barra antes de descompactar
        if image.width * image.height > 40_000_000:
            raise ValueError("a imagem excede 40 megapixels")
        # Preserva transparência para PNGs/WebP ou converte para RGB se necessário
        if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
            # WebP suporta RGBA nativamente
            optimized_mode = "RGBA"
        else:
            optimized_mode = "RGB"
        
        image = image.convert(optimized_mode)

        # Redimensionamento inteligente de acordo com o tipo
        if asset_type == "LOGO":
            max_size = (600, 600)
        elif asset_type == "COVER":
            max_size = (1920, 1080)
        else:
            max_size = (1600, 1200)

        image.thumbnail(max_size, Image.Resampling.LANCZOS)

        out_buffer = io.BytesIO()
        image.save(out_buffer, format="WEBP", quality=85, method=6)
        optimized_data = out_buffer.getvalue()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Não foi possível processar a imagem: {str(e)}",
        )

    asset_id = str(uuid.uuid4())
    clean_filename = f"{asset_type.lower()}_{asset_id[:8]}.webp"

    media_asset = MediaAsset(
        id=asset_id,
        organization_id=venue.organization_id,
        venue_id=venue.id,
        court_id=court_id if asset_type == "COURT" else None,
        asset_type=asset_type,
        filename=clean_filename,
        content_type="image/webp",
        file_size=len(optimized_data),
        file_data=optimized_data,
    )
    db.add(media_asset)

    asset_public_url = f"/api/v1/media/{asset_id}"

    # Atualizar campos correspondentes no Venue ou Court
    if asset_type == "LOGO":
        venue.logo_url = asset_public_url
    elif asset_type == "COVER":
        venue.cover_image_url = asset_public_url
    elif asset_type == "COURT" and court_id:
        existing_imgs_res = await db.execute(
            select(CourtImage).where(CourtImage.court_id == court_id)
        )
        existing_count = len(existing_imgs_res.scalars().all())
        court_img = CourtImage(
            court_id=court_id,
            image_url=asset_public_url,
            sort_order=existing_count,
            is_primary=(existing_count == 0),
        )
        db.add(court_img)

    await db.commit()
    await db.refresh(media_asset)

    return {
        "id": media_asset.id,
        "url": asset_public_url,
        "asset_type": media_asset.asset_type,
        "filename": media_asset.filename,
        "content_type": media_asset.content_type,
        "file_size": media_asset.file_size,
        "created_at": media_asset.created_at.isoformat() if media_asset.created_at else None,
    }


@router.get("/{asset_id}")
async def get_media_asset(
    asset_id: str,
    db: AsyncSession = Depends(get_db),
):
    """
    Retorna o binário da imagem diretamente com cache público HTTP agressivo.
    """
    res = await db.execute(select(MediaAsset).where(MediaAsset.id == asset_id))
    asset = res.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=404, detail="Mídia não encontrada.")

    return Response(
        content=asset.file_data,
        media_type=asset.content_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "Content-Disposition": f'inline; filename="{asset.filename}"',
        },
    )


@router.get("/venues/{venue_id}/gallery")
async def list_venue_media(
    venue_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    """
    Lista todos os assets de mídia associados à arena.
    """
    await verify_venue_access(venue_id, payload, db)

    res = await db.execute(
        select(MediaAsset)
        .where(MediaAsset.venue_id == venue_id)
        .order_by(MediaAsset.created_at.desc())
    )
    assets = res.scalars().all()

    return [
        {
            "id": a.id,
            "url": f"/api/v1/media/{a.id}",
            "asset_type": a.asset_type,
            "court_id": a.court_id,
            "filename": a.filename,
            "file_size": a.file_size,
            "created_at": a.created_at.isoformat() if a.created_at else None,
        }
        for a in assets
    ]


@router.delete("/{asset_id}")
async def delete_media_asset(
    asset_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    """
    Exclui um asset de mídia e limpa referências no Venue e CourtImage.
    """
    res = await db.execute(select(MediaAsset).where(MediaAsset.id == asset_id))
    asset = res.scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=404, detail="Mídia não encontrada.")

    await verify_venue_access(asset.venue_id, payload, db)

    asset_url = f"/api/v1/media/{asset_id}"

    # Limpar referências na arena
    venue_res = await db.execute(select(Venue).where(Venue.id == asset.venue_id))
    venue = venue_res.scalar_one_or_none()
    if venue:
        if venue.logo_url == asset_url:
            venue.logo_url = None
        if venue.cover_image_url == asset_url:
            venue.cover_image_url = None

    # Limpar referências em CourtImage
    court_imgs = await db.execute(
        select(CourtImage).where(CourtImage.image_url == asset_url)
    )
    for c_img in court_imgs.scalars().all():
        await db.delete(c_img)

    await db.delete(asset)
    await db.commit()

    return {"success": True, "message": "Imagem removida com sucesso."}


@router.get("/courts/{court_id}/images")
async def list_court_images(
    court_id: str,
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(CourtImage)
        .where(CourtImage.court_id == court_id)
        .order_by(CourtImage.is_primary.desc(), CourtImage.sort_order.asc())
    )
    res = await db.execute(stmt)
    images = res.scalars().all()
    return [
        {
            "id": img.id,
            "court_id": img.court_id,
            "image_url": img.image_url,
            "sort_order": img.sort_order,
            "is_primary": bool(img.is_primary),
        }
        for img in images
    ]


class ReorderImagesPayload(BaseModel):
    image_ids: List[str]


@router.put("/courts/{court_id}/images/reorder")
async def reorder_court_images(
    court_id: str,
    payload_data: ReorderImagesPayload,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    court_res = await db.execute(select(Court).where(Court.id == court_id))
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")
    await verify_venue_access(court.venue_id, payload, db)

    for idx, img_id in enumerate(payload_data.image_ids):
        res = await db.execute(select(CourtImage).where(CourtImage.id == img_id, CourtImage.court_id == court_id))
        img = res.scalar_one_or_none()
        if img:
            img.sort_order = idx

    await db.commit()
    return {"success": True, "message": "Ordem das fotos atualizada com sucesso."}


@router.put("/courts/{court_id}/images/{image_id}/primary")
async def set_primary_court_image(
    court_id: str,
    image_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    court_res = await db.execute(select(Court).where(Court.id == court_id))
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")
    await verify_venue_access(court.venue_id, payload, db)

    all_imgs = await db.execute(select(CourtImage).where(CourtImage.court_id == court_id))
    target_found = False
    for img in all_imgs.scalars().all():
        if img.id == image_id:
            img.is_primary = True
            img.sort_order = 0
            target_found = True
        else:
            img.is_primary = False
            if img.sort_order == 0:
                img.sort_order = 1

    if not target_found:
        raise HTTPException(status_code=404, detail="Imagem não encontrada na quadra.")

    await db.commit()
    return {"success": True, "message": "Imagem principal definida com sucesso."}


@router.delete("/courts/{court_id}/images/{image_id}")
async def delete_court_image(
    court_id: str,
    image_id: str,
    payload: dict = Depends(require_roles("MANAGER", "SUPERADMIN")),
    db: AsyncSession = Depends(get_db),
):
    court_res = await db.execute(select(Court).where(Court.id == court_id))
    court = court_res.scalar_one_or_none()
    if not court:
        raise HTTPException(status_code=404, detail="Quadra não encontrada.")
    await verify_venue_access(court.venue_id, payload, db)

    img_res = await db.execute(select(CourtImage).where(CourtImage.id == image_id, CourtImage.court_id == court_id))
    img = img_res.scalar_one_or_none()
    if not img:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")

    image_url = img.image_url
    was_primary = img.is_primary

    # Excluir CourtImage
    await db.delete(img)

    # Se havia um MediaAsset correspondente, excluir
    if "/api/v1/media/" in image_url:
        asset_id = image_url.split("/api/v1/media/")[-1]
        asset_res = await db.execute(select(MediaAsset).where(MediaAsset.id == asset_id))
        asset = asset_res.scalar_one_or_none()
        if asset:
            await db.delete(asset)

    # Se a imagem excluída era a primária, promover a próxima imagem da quadra
    if was_primary:
        await db.flush()  # sem isso a consulta ainda devolve a foto excluída
        next_res = await db.execute(
            select(CourtImage)
            .where(CourtImage.court_id == court_id)
            .order_by(CourtImage.sort_order.asc())
        )
        next_img = next_res.scalars().first()
        if next_img:
            next_img.is_primary = True
            next_img.sort_order = 0

    await db.commit()
    return {"success": True, "message": "Foto da quadra excluída com sucesso."}
