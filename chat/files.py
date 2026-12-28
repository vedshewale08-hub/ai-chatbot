"""Uploaded file ko AI ke liye tayyar karta hai."""
from pathlib import Path

from pypdf import PdfReader
from rest_framework.exceptions import ValidationError

MAX_SIZE = 5 * 1024 * 1024
MAX_CHARS = 50_000
TEXT_TYPES = {".txt", ".md", ".csv", ".json", ".py", ".js", ".html", ".css", ".sql", ".java", ".c", ".cpp"}
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


def read_upload(upload):
    """Message model ke fields wapas karta hai."""
    if upload.size > MAX_SIZE:
        raise ValidationError({"detail": "File 5 MB se chhoti honi chahiye."})
    name = Path(upload.name).name[:200]
    ext = Path(name).suffix.lower()

    if ext in IMAGE_TYPES:
        return {"file_name": name, "image": upload.read(), "image_type": IMAGE_TYPES[ext]}

    if ext == ".pdf":
        try:
            text = ""
            for page in PdfReader(upload).pages:
                text += (page.extract_text() or "") + "\n"
                if len(text) >= MAX_CHARS:
                    break
        except Exception:
            raise ValidationError({"detail": "PDF read nahi ho payi."})
    elif ext in TEXT_TYPES:
        text = upload.read().decode("utf-8", errors="replace")
    else:
        raise ValidationError({"detail": "Ye file type supported nahi hai."})

    text = text.replace("\x00", "").strip()
    if not text:
        raise ValidationError({"detail": "File me text nahi mila (scanned PDF ho sakti hai)."})
    if len(text) > MAX_CHARS:
        text = text[:MAX_CHARS] + "\n[File lambi hai, baaki hissa kaat diya gaya]"
    return {"file_name": name, "file_text": text}
