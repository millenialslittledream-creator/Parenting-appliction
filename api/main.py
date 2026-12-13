from fastapi import FastAPI

from app import content, family, home, records, staffauth

app = FastAPI(title="Little Dream API", docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)

for module in (family, records, staffauth, content, home):
    app.include_router(module.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"ok": True}
