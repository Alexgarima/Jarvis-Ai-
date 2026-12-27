"""
JARVIS Local / Self-Hosted Zero-Shot Voice Cloning Server.

Implements the exact HTTP contract expected by src/modules/VoiceCloneManager.ts:
  - GET  /health
  - POST /synthesize

Supports real neural zero-shot voice cloning using Coqui XTTS-v2 (default)
so Hindi, Hinglish (routed as 'hi'), and English replies are spoken in the
user's actual reference voice timbre — both online (HTTPS) and 100% offline
on loopback (http://127.0.0.1:8020) once model weights are downloaded.

LICENSE NOTE:
  - Coqui XTTS-v2 weights are under CPML (non-commercial unless licensed).
  - For commercial-friendly MIT alternatives, set up Chatterbox Multilingual
    or OpenVoice v2 following README.md.
"""

import base64
import hashlib
import os
import shutil
import subprocess
import tempfile
import threading
import time
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ENGINE_CHOICE = os.getenv("CLONE_ENGINE", "xtts_v2").strip().lower()
HOST = os.getenv("CLONE_HOST", "127.0.0.1").strip()
PORT = int(os.getenv("CLONE_PORT", "8020"))
MAX_TEXT_LEN = 1000
MAX_REF_BYTES = 15 * 1024 * 1024  # 15 MB

app = FastAPI(title="JARVIS Zero-Shot Voice Clone Server", version="1.0.0")

# Localhost/WebView APK requests come from capacitor://localhost or https:// origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

_model_lock = threading.Lock()
_tts_model = None
_model_error: Optional[str] = None
_model_device: str = "cpu"
_ref_cache_dir = tempfile.mkdtemp(prefix="jarvis_clone_refs_")


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=MAX_TEXT_LEN)
    language: str = Field(default="hi")
    rawLanguage: Optional[str] = Field(default=None)
    speed: float = Field(default=1.0, ge=0.5, le=1.6)
    referenceAudioDataUrl: str = Field(..., min_length=20)
    referenceMimeType: Optional[str] = Field(default="audio/webm")
    consentConfirmed: bool = Field(default=False)


def _decode_data_url(data_url: str) -> tuple[bytes, str]:
    raw = data_url.strip()
    mime = "audio/webm"
    b64_part = raw
    if raw.startswith("data:"):
        comma = raw.find(",")
        if comma < 0:
            raise HTTPException(status_code=400, detail="Malformed referenceAudioDataUrl.")
        header = raw[5:comma]
        if ";" in header:
            mime = header.split(";", 1)[0].strip().lower() or mime
        else:
            mime = header.strip().lower() or mime
        b64_part = raw[comma + 1 :]
    try:
        audio_bytes = base64.b64decode(b64_part, validate=False)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 reference audio: {exc}") from exc
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Reference audio is empty.")
    if len(audio_bytes) > MAX_REF_BYTES:
        raise HTTPException(status_code=413, detail="Reference audio exceeds 15 MB limit.")
    return audio_bytes, mime


def _guess_extension(mime: str) -> str:
    if "wav" in mime:
        return ".wav"
    if "mpeg" in mime or "mp3" in mime:
        return ".mp3"
    if "mp4" in mime or "m4a" in mime or "aac" in mime:
        return ".m4a"
    if "ogg" in mime or "opus" in mime:
        return ".ogg"
    return ".webm"


def _prepare_reference_wav(audio_bytes: bytes, mime: str) -> str:
    """
    Cache converted 24kHz mono WAV by SHA-256 of the reference bytes so repeated
    requests avoid re-running ffmpeg on every sentence.
    """
    digest = hashlib.sha256(audio_bytes).hexdigest()[:24]
    cached_wav = os.path.join(_ref_cache_dir, f"ref_{digest}.wav")
    if os.path.isfile(cached_wav) and os.path.getsize(cached_wav) > 1000:
        return cached_wav

    ext = _guess_extension(mime)
    tmp_in = os.path.join(_ref_cache_dir, f"in_{digest}{ext}")
    with open(tmp_in, "wb") as f:
        f.write(audio_bytes)

    if ext == ".wav" and shutil.which("ffmpeg") is None:
        return tmp_in

    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin is None:
        # Leave raw file for TTS loader; some formats still work via soundfile/torchaudio
        if ext == ".wav":
            return tmp_in
        raise HTTPException(
            status_code=422,
            detail="ffmpeg is required to convert browser WebM/M4A/OGG recordings to WAV. Install ffmpeg or upload a .wav file.",
        )

    try:
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                tmp_in,
                "-ac",
                "1",
                "-ar",
                "24000",
                "-t",
                "25",  # cap reference duration to 25s for clean zero-shot embedding
                cached_wav,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=20,
        )
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"ffmpeg conversion failed: {exc}") from exc
    finally:
        try:
            if os.path.isfile(tmp_in):
                os.remove(tmp_in)
        except OSError:
            pass

    return cached_wav


def _load_xtts_model():
    global _tts_model, _model_error, _model_device
    if _tts_model is not None:
        return _tts_model
    with _model_lock:
        if _tts_model is not None:
            return _tts_model
        try:
            import torch
            from TTS.api import TTS

            _model_device = "cuda" if torch.cuda.is_available() else "cpu"
            # Note: On first run, Coqui XTTS-v2 (~1.8 GB) downloads once, then works 100% offline.
            model = TTS("tts_models/multilingual/multi-dataset/xtts_v2").to(_model_device)
            _tts_model = model
            _model_error = None
            return _tts_model
        except Exception as exc:
            _model_error = str(exc)
            raise HTTPException(
                status_code=503,
                detail=f"XTTS-v2 model failed to load: {exc}. Run `pip install -r requirements.txt` and ensure CPML license terms are accepted (COQUI_TOS_AGREED=1).",
            ) from exc


def _normalize_lang(lang: str) -> str:
    l = (lang or "hi").strip().lower()
    if l in ("hi", "hindi", "hinglish", "hi-in"):
        return "hi"
    if l in ("en", "english", "en-in", "en-us", "en-gb"):
        return "en"
    return "hi"


@app.get("/health")
def health():
    return {
        "ok": True,
        "engine": ENGINE_CHOICE,
        "modelLoaded": _tts_model is not None,
        "device": _model_device,
        "ffmpegAvailable": shutil.which("ffmpeg") is not None,
        "lastError": _model_error,
        "offlineReady": _tts_model is not None,
    }


@app.post("/synthesize")
def synthesize(req: SynthesizeRequest):
    if not req.consentConfirmed:
        raise HTTPException(
            status_code=400,
            detail="Explicit user consent (consentConfirmed: true) is required before cloning.",
        )

    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text cannot be empty.")

    audio_bytes, mime = _decode_data_url(req.referenceAudioDataUrl)
    ref_wav_path = _prepare_reference_wav(audio_bytes, req.referenceMimeType or mime)
    target_lang = _normalize_lang(req.language)

    out_fd, out_wav_path = tempfile.mkstemp(prefix="jarvis_out_", suffix=".wav")
    os.close(out_fd)

    started = time.time()
    try:
        if ENGINE_CHOICE != "xtts_v2":
            raise HTTPException(
                status_code=501,
                detail=f"CLONE_ENGINE='{ENGINE_CHOICE}' is not implemented in this default script yet. Use CLONE_ENGINE=xtts_v2 or plug in your Chatterbox/OpenVoice v2 handler.",
            )

        tts = _load_xtts_model()
        with _model_lock:
            tts.tts_to_file(
                text=text,
                speaker_wav=ref_wav_path,
                language=target_lang,
                file_path=out_wav_path,
                speed=req.speed,
            )

        with open(out_wav_path, "rb") as f:
            wav_bytes = f.read()

        if not wav_bytes:
            raise HTTPException(status_code=500, detail="Generated WAV output was empty.")

        return {
            "ok": True,
            "engine": f"Coqui XTTS-v2 ({_model_device})",
            "mimeType": "audio/wav",
            "language": target_lang,
            "latencyMs": int((time.time() - started) * 1000),
            "audioBase64": base64.b64encode(wav_bytes).decode("ascii"),
        }
    finally:
        try:
            if os.path.isfile(out_wav_path):
                os.remove(out_wav_path)
        except OSError:
            pass


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT)
