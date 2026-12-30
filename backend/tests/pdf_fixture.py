"""Write a small text PDF without extra dependencies (test fixture only)."""


def make_pdf(pages: list[list[str]]) -> bytes:
    objects = []

    def add(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    font = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    page_ids, content_ids = [], []
    pages_id_placeholder = len(objects) + 1 + 2 * len(pages)
    for lines in pages:
        stream = "BT /F1 11 Tf 50 750 Td 14 TL " + " ".join(
            "(" + l.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ") '" for l in lines) + " ET"
        data = stream.encode("latin-1")
        cid = add(b"<< /Length %d >>\nstream\n" % len(data) + data + b"\nendstream")
        pid = add(("<< /Type /Page /Parent %d 0 R /MediaBox [0 0 612 792] /Contents %d 0 R "
                   "/Resources << /Font << /F1 %d 0 R >> >> >>" % (pages_id_placeholder, cid, font)).encode())
        content_ids.append(cid)
        page_ids.append(pid)
    pages_id = add(("<< /Type /Pages /Kids [%s] /Count %d >>" % (
        " ".join(f"{p} 0 R" for p in page_ids), len(page_ids))).encode())
    assert pages_id == pages_id_placeholder
    catalog = add(b"<< /Type /Catalog /Pages %d 0 R >>" % pages_id)

    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, catalog, xref)
    return bytes(out)
