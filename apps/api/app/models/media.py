import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.orm import relationship

from app.core.database import Base


class MediaAsset(Base):
    __tablename__ = "media_assets"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    venue_id = Column(String(36), ForeignKey("venues.id", ondelete="CASCADE"), nullable=False, index=True)
    court_id = Column(String(36), ForeignKey("courts.id", ondelete="SET NULL"), nullable=True, index=True)
    
    asset_type = Column(String(50), nullable=False) # LOGO, COVER, GALLERY, COURT
    filename = Column(String(255), nullable=False)
    content_type = Column(String(100), nullable=False) # image/webp, image/jpeg, image/png
    file_size = Column(Integer, nullable=False)
    file_data = Column(LargeBinary, nullable=False)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    organization = relationship("Organization")
    venue = relationship("Venue")
    court = relationship("Court")
