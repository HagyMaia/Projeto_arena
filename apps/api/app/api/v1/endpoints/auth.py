import json
import secrets
import httpx
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import PUBLIC_PASSWORDS, settings
from app.core.database import get_db
from app.core.security import create_access_token, get_current_user_payload, get_password_hash, verify_password
from app.models.user import User
from app.schemas.user import Token, UserCreate, UserResponse

from jose import JWTError, jwt
from typing import Optional
from pydantic import Field
from sqlalchemy import func
from app.core.rate_limit import rate_limit
from app.services.email_service import send_html_email, smtp_configured

router = APIRouter(prefix="/auth", tags=["Autenticação"])


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("register", 10, 3600))],
)
async def register(user_in: UserCreate, db: AsyncSession = Depends(get_db)):
    # Checar se email já existe
    existing = await db.execute(select(User).where(User.email == user_in.email))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Já existe um usuário cadastrado com este e-mail."
        )

    user = User(
        email=user_in.email,
        hashed_password=get_password_hash(user_in.password),
        full_name=user_in.full_name,
        phone=user_in.phone,
        role="PLAYER"  # Auto-cadastro público atribui exclusivamente o papel PLAYER
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@router.post("/login", response_model=Token, dependencies=[Depends(rate_limit("login", 10, 300))])
async def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(User).where(User.email == form_data.username))
    user = result.scalar_one_or_none()

    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-mail ou senha incorretos",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Usuário inativo.")

    if settings.is_production and form_data.password in PUBLIC_PASSWORDS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Esta senha não é mais aceita por segurança. Fale com o suporte para definir uma nova."
        )

    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    token = create_access_token(
        subject=user.id,
        role=user.role,
        password_hash=user.hashed_password,
        expires_delta=access_token_expires
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "role": user.role,
        "user_id": user.id,
        "full_name": user.full_name,
        "email": user.email
    }



@router.get("/me", response_model=UserResponse)
async def get_me(
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    user_id = payload.get("sub")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")
    return user


class ProfileUpdate(BaseModel):
    full_name: str = Field(min_length=2, max_length=255)
    phone: Optional[str] = Field(None, max_length=30)


@router.put("/me", response_model=UserResponse)
async def update_me(
    data: ProfileUpdate,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    """O próprio usuário altera nome e telefone. E-mail e papel não mudam por aqui."""
    name, digits = data.full_name.strip(), "".join(c for c in data.phone or "" if c.isdigit())
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Informe seu nome.")
    if digits and not 10 <= len(digits) <= 13:
        raise HTTPException(status_code=422, detail="Informe o telefone com DDD.")
    user = await db.get(User, payload["sub"])
    user.full_name, user.phone = name, (data.phone or "").strip() or None
    await db.commit()
    await db.refresh(user)
    return user


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=72)


@router.post("/change-password", dependencies=[Depends(rate_limit("change-password", 10, 900))])
async def change_password(
    data: PasswordChange,
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db)
):
    """Encerra as outras sessões e devolve um novo token para a atual."""
    user = await db.get(User, payload["sub"])
    if not verify_password(data.current_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="A senha atual não confere.")
    if data.new_password in PUBLIC_PASSWORDS:
        raise HTTPException(status_code=422, detail="Escolha outra senha.")
    user.hashed_password = get_password_hash(data.new_password)
    await db.commit()
    return {"access_token": create_access_token(subject=user.id, role=user.role, password_hash=user.hashed_password)}


class GoogleLoginRequest(BaseModel):
    credential: str


async def verify_google_credential(credential: str) -> dict:
    """
    Valida a credencial emitida pelo Google (OpenID Connect ID Token ou OAuth2 Access Token)
    utilizando as APIs oficiais do Google de verificação de tokens (oauth2.googleapis.com).
    Valida: assinatura criptográfica, emissor, expiração, integridade e verificação do e-mail.
    """
    if not credential or not isinstance(credential, str) or len(credential.strip()) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Credencial oficial do Google inválida ou não informada."
        )

    cred = credential.strip()
    is_jwt = cred.count(".") == 2

    async with httpx.AsyncClient(timeout=10.0) as client:
        if is_jwt:
            # Fluxo Google Identity Services / OpenID Connect ID Token
            url = f"https://oauth2.googleapis.com/tokeninfo?id_token={cred}"
            try:
                resp = await client.get(url)
            except httpx.RequestError as exc:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=f"Não foi possível conectar ao serviço de verificação do Google: {str(exc)}"
                )

            if resp.status_code != 200:
                err_msg = "Credencial ID Token do Google inválida ou expirada."
                try:
                    err_data = resp.json()
                    if err_data.get("error_description"):
                        err_msg = f"Falha na validação Google: {err_data['error_description']}"
                except Exception:
                    pass
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=err_msg
                )

            claims = resp.json()

            # 1. Validar emissor oficial do Google
            iss = claims.get("iss", "")
            if iss not in ("https://accounts.google.com", "accounts.google.com"):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Emissor do token Google inválido."
                )

            # 2. Validar expiração
            exp = int(claims.get("exp", 0))
            if datetime.now(timezone.utc).timestamp() > exp:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token do Google expirado. Realize novo login."
                )

            # 3. Validar e-mail verificado
            email_verified = claims.get("email_verified")
            if str(email_verified).lower() not in ("true", "1"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="O e-mail da conta Google não foi verificado pelo Google."
                )

            # 4. Validar audiência se GOOGLE_CLIENT_ID estiver configurado no backend
            if settings.GOOGLE_CLIENT_ID:
                aud = claims.get("aud")
                if aud != settings.GOOGLE_CLIENT_ID:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Token emitido para uma aplicação Google incompatível (Client ID inválido)."
                    )

            return {
                "sub": claims.get("sub"),
                "email": claims.get("email"),
                "name": claims.get("name") or claims.get("email", "").split("@")[0],
                "picture": claims.get("picture"),
            }
        else:
            # Fluxo Google OAuth2 Access Token (via popup oficial Google)
            tokeninfo_url = f"https://oauth2.googleapis.com/tokeninfo?access_token={cred}"
            try:
                resp = await client.get(tokeninfo_url)
            except httpx.RequestError as exc:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=f"Não foi possível conectar ao serviço de verificação do Google: {str(exc)}"
                )

            if resp.status_code != 200:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token de acesso Google inválido ou expirado."
                )

            token_info = resp.json()

            # Validar audiência se configurado
            if settings.GOOGLE_CLIENT_ID:
                aud = token_info.get("aud")
                if aud != settings.GOOGLE_CLIENT_ID:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Token emitido para uma aplicação Google incompatível (Client ID inválido)."
                    )

            # Obter perfil do usuário diretamente do Google
            userinfo_url = "https://www.googleapis.com/oauth2/v3/userinfo"
            userinfo_resp = await client.get(userinfo_url, headers={"Authorization": f"Bearer {cred}"})
            if userinfo_resp.status_code != 200:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Falha ao obter perfil de usuário autenticado no Google."
                )

            profile = userinfo_resp.json()
            if not profile.get("email_verified", True):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="O e-mail da conta Google não foi verificado pelo Google."
                )

            return {
                "sub": profile.get("sub") or token_info.get("user_id"),
                "email": profile.get("email") or token_info.get("email"),
                "name": profile.get("name") or (profile.get("email") or "").split("@")[0],
                "picture": profile.get("picture"),
            }


@router.post("/google", response_model=Token)
async def google_login(payload: GoogleLoginRequest, db: AsyncSession = Depends(get_db)):
    """
    Autenticação real com Google Identity Services / OpenID Connect.
    Valida a assinatura criptográfica do ID Token diretamente junto aos servidores do Google.
    Cria ou autentica o usuário garantindo que novos cadastros recebam exclusivamente papel PLAYER.
    Gestores e Super Admins legítimos mantêm suas permissões prévias sem possibilidade de escalonamento.
    """
    if not payload.credential:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Credencial oficial do Google ausente. Autenticação rejeitada."
        )

    claims = await verify_google_credential(payload.credential)

    email = claims.get("email", "").strip().lower()
    name = (claims.get("name") or claims.get("given_name") or email.split("@")[0]).strip()
    picture = claims.get("picture")

    if not email or "@" not in email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A credencial Google não retornou um e-mail válido."
        )

    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()

    if not user:
        random_pass = secrets.token_urlsafe(32)
        user = User(
            email=email,
            hashed_password=get_password_hash(random_pass),
            full_name=name,
            role="PLAYER",  # Novos cadastros sempre recebem PLAYER
            avatar_url=picture,
            is_active=True
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
    else:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Esta conta está suspensa ou inativa. Contate o administrador."
            )
        # Atualiza avatar ou nome se ainda não estiverem preenchidos
        updated = False
        if picture and not user.avatar_url:
            user.avatar_url = picture
            updated = True
        if name and not user.full_name:
            user.full_name = name
            updated = True
        if updated:
            await db.commit()
            await db.refresh(user)

    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    token = create_access_token(
        subject=user.id,
        role=user.role,
        password_hash=user.hashed_password,
        expires_delta=access_token_expires
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "role": user.role,
        "user_id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "avatar_url": user.avatar_url
    }



class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    token: str
    password: str = Field(min_length=8, max_length=72)


RESET_TOKEN_MINUTES = 30


def _reset_secret(user: User) -> str:
    # O hash atual entra na chave: o link deixa de valer assim que a senha muda (uso único).
    return f"{settings.SECRET_KEY}:reset:{user.hashed_password}"


def create_password_reset_token(user: User) -> str:
    expires = datetime.now(timezone.utc) + timedelta(minutes=RESET_TOKEN_MINUTES)
    return jwt.encode({"sub": user.id, "exp": expires, "purpose": "password_reset"}, _reset_secret(user), algorithm=settings.ALGORITHM)


@router.post("/forgot-password", dependencies=[Depends(rate_limit("forgot-password", 5, 900))])
async def forgot_password(req: ForgotPasswordRequest, db: AsyncSession = Depends(get_db)):
    if not smtp_configured() and settings.ENVIRONMENT != "testing":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A recuperação por e-mail está indisponível. Entre com Google ou fale com o suporte."
        )
    result = await db.execute(select(User).where(func.lower(User.email) == req.email.strip().lower()))
    user = result.scalars().first()
    if user and user.is_active:
        link = f"{settings.PUBLIC_BASE_URL}/redefinir-senha?token={create_password_reset_token(user)}"
        await send_html_email(
            user.email,
            "Redefinição de senha - ArenaGo",
            f"<p>Recebemos um pedido para redefinir sua senha no ArenaGo.</p>"
            f"<p><a href=\"{link}\">Criar nova senha</a></p>"
            f"<p>O link vale por {RESET_TOKEN_MINUTES} minutos. Se você não fez o pedido, ignore este e-mail.</p>",
        )
    return {"message": "Se o e-mail informado estiver cadastrado, enviaremos o link de redefinição."}


@router.post("/reset-password", dependencies=[Depends(rate_limit("reset-password", 10, 900))])
async def reset_password(req: ResetPasswordRequest, db: AsyncSession = Depends(get_db)):
    invalid = HTTPException(status_code=400, detail="Link inválido ou expirado. Solicite um novo.")
    try:
        user_id = jwt.get_unverified_claims(req.token).get("sub")
    except JWTError:
        raise invalid
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user or not user.is_active:
        raise invalid
    try:
        claims = jwt.decode(req.token, _reset_secret(user), algorithms=[settings.ALGORITHM])
    except JWTError:
        raise invalid
    if claims.get("purpose") != "password_reset":
        raise invalid
    user.hashed_password = get_password_hash(req.password)
    await db.commit()
    return {"message": "Senha redefinida. Você já pode entrar."}
