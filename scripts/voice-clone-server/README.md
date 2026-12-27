# JARVIS Zero-Shot Voice Cloning Server (Online & Offline)

Yeh optional companion server aapki **real recorded voice** mein Hindi, Hinglish (Devanagari/routed as `hi`), aur English replies generate karta hai — bina kisi fake pitch-shifting ke.

> **Honesty / Hardware Reality:** Android WebView JS (Vivo V2065, 4 GB RAM) apne aap 1.8 GB XTTS-v2 neural model directly nahi chala sakta. Isliye yeh lightweight FastAPI server do tareekon se use hota hai:
> 1. **PC / GPU / Cloud (Online ya LAN):** High quality aur fast cloning (`https://...` ya `http://192.168.x.x:8020`).
> 2. **Offline Voice Pack Download:** Ek baar server connect karke Custom Voice Studio mein **Download Offline Voice Pack** dabayein — sabhi zaroori offline replies aapki **real cloned voice** mein phone ke IndexedDB cache mein save ho jayenge aur bina internet / bina server ke 100% offline bajenge!
> 3. **Local Loopback (`http://127.0.0.1:8020`):** Agar aap PC par ya compatible device par `server.py` locally chalate hain, to model weights ek baar download hone ke baad bina internet ke bhi naye sentences clone ho sakte hain.

## Quick Setup (Python 3.9–3.11 + ffmpeg)

```bash
cd scripts/voice-clone-server
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Accept Coqui XTTS-v2 CPML terms (non-commercial) once:
export COQUI_TOS_AGREED=1   # Windows PowerShell: $env:COQUI_TOS_AGREED="1"

# Start server on localhost:8020 (or set CLONE_HOST=0.0.0.0 for LAN phone access)
python server.py
```

### Verify Server

```bash
curl http://127.0.0.1:8020/health
```

Phir JARVIS → **Custom Voice Studio** → **Zero-Shot Clone Server** mein:
- Same device: `http://127.0.0.1:8020`
- Same Wi-Fi phone → PC: `http://<PC-LAN-IP>:8020` (start server with `CLONE_HOST=0.0.0.0`)
- Cloud GPU / Public server: `https://your-clone-domain.example`

**Test** dabayein → **Save Custom Voice Profile** karein → **Download Offline Voice Pack** dabayein.

## License Notes

- **Coqui XTTS-v2** (`coqui-tts`): Coqui Public Model License (**CPML — non-commercial** unless separately licensed).
- **Commercial-friendly MIT alternatives:** Chatterbox Multilingual / Nano (MIT) ya OpenVoice v2 (MIT) — aap `POST /synthesize` contract match karke unka backend plug in kar sakte hain.

## Privacy & Consent

- `server.py` explicit `consentConfirmed: true` check karta hai.
- Sirf apni awaaz ya explicit permission wali voice record/import karein.
- Temp output WAV files har request ke baad turant delete ho jati hain.
