from pydantic import BaseModel


class CsvRowError(BaseModel):
    row: int
    column: str
    reason: str


class CsvImportResponse(BaseModel):
    imported_count: int
    total_ars: str
