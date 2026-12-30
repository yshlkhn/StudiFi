"""Turn a PDF into overlapping text chunks that keep their page number."""
import io
import re
from dataclasses import dataclass

from pypdf import PdfReader


@dataclass
class Chunk:
    index: int
    page: int
    text: str


def extract_pages(pdf_bytes: bytes) -> list[tuple[int, str]]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages = []
    for number, page in enumerate(reader.pages, start=1):
        try:
            text = page.extract_text() or ""
        except Exception:  # a single broken page should not fail the whole file
            text = ""
        text = clean_text(text)
        if text:
            pages.append((number, text))
    return pages


def clean_text(text: str) -> str:
    text = text.replace("\x00", " ")
    text = re.sub(r"-\n(\w)", r"\1", text)        # re-join hyphenated line breaks
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def chunk_pages(pages: list[tuple[int, str]], size: int = 1200, overlap: int = 200,
                limit: int = 400) -> list[Chunk]:
    """Split each page into ~`size` character windows, breaking on sentence/paragraph ends."""
    chunks: list[Chunk] = []
    for page_number, text in pages:
        start = 0
        while start < len(text) and len(chunks) < limit:
            end = min(start + size, len(text))
            if end < len(text):
                window = text[start:end]
                cut = max(window.rfind("\n\n"), window.rfind(". "), window.rfind("? "), window.rfind("! "))
                if cut > size * 0.5:
                    end = start + cut + 1
            piece = text[start:end].strip()
            if len(piece) >= 40:
                chunks.append(Chunk(index=len(chunks), page=page_number, text=piece))
            if end >= len(text):
                break
            start = max(end - overlap, start + 1)
    return chunks
