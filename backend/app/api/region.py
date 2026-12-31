from fastapi import APIRouter

from app.schemas.region import RegionOut
from app.services.region import service_region

router = APIRouter()


@router.get("/region")
async def get_region() -> RegionOut:
    region = service_region()
    return RegionOut(name=region.name, start=region.start, boundary=region.boundary)
