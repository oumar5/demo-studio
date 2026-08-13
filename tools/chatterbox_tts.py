#!/usr/bin/env python3
"""Portable JSON adapter for Chatterbox Multilingual TTS."""
from __future__ import annotations
import argparse
import json
import os
import platform
from pathlib import Path

def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--request", required=True)
    args = parser.parse_args()
    os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
    import torch
    import torchaudio as ta
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    payload = json.loads(Path(args.request).read_text(encoding="utf-8"))
    requests = payload.get("requests", [])
    if not requests:
        raise SystemExit("No Chatterbox narration requested.")
    configured = os.environ.get("CHATTERBOX_DEVICE", "").strip()
    if configured:
        device = configured
    elif torch.cuda.is_available():
        device = "cuda"
    elif platform.machine() == "arm64" and torch.backends.mps.is_available():
        device = "mps"
    else:
        device = "cpu"
    model = ChatterboxMultilingualTTS.from_pretrained(device=device, t3_model="v3")
    options = {
        "language_id": payload.get("language", "fr").lower(),
        "exaggeration": float(payload.get("exaggeration", 0.55)),
        "cfg_weight": float(payload.get("cfgWeight", 0.4)),
    }
    if payload.get("reference"):
        options["audio_prompt_path"] = str(Path(payload["reference"]).expanduser().resolve())
    for item in requests:
        output = Path(item["output"]).expanduser().resolve()
        output.parent.mkdir(parents=True, exist_ok=True)
        ta.save(str(output), model.generate(item["text"], **options), model.sr)

if __name__ == "__main__":
    main()
